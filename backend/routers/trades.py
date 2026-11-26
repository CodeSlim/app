"""Trade ledger: per-user CRUD, stats, wash-sale flags and CSV/Excel export."""

import csv
import io
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from openpyxl import Workbook
from openpyxl.styles import Font

from clerk_auth import require_user
from lib.dates import today_iso
from lib.db import db
from models.trade import Bucket, EquityPoint, LedgerMeta, LedgerStats, Trade, TradeIn

router = APIRouter()

DEFAULT_SETUPS = ["Breakout", "Pullback", "Momentum", "Reversal", "Gap & Go", "VWAP", "Other"]
DEFAULT_TAGS = ["Breakout", "Pullback", "Gap-Up", "News Catalyst", "Swing Trade", "Momentum"]
WASH_WINDOW_DAYS = 30


def _compute(t: TradeIn) -> dict:
    direction = 1 if t.side == "long" else -1
    gross = (t.exit_price - t.entry_price) * t.shares * direction
    net = gross - t.fees
    cost = t.entry_price * t.shares
    realized = t.realized_override if t.realized_override is not None else net
    return {
        "gross_pl": round(gross, 4),
        "net_pl": round(net, 4),
        "return_pct": round(net / cost * 100, 4) if cost else 0,
        "realized_gain_loss": round(realized, 4),
        "adjusted_realized": round(realized + t.wash_sale_adjustment, 4),
    }


def _filters(user_id: str, ticker: Optional[str], setup: Optional[str], tag: Optional[str],
             date_from: Optional[str], date_to: Optional[str]) -> dict:
    q: dict = {"user_id": user_id}
    if ticker:
        q["ticker"] = ticker.strip().upper()
    if setup:
        q["setup_type"] = setup
    if tag:
        q["tags"] = tag
    if date_from or date_to:
        rng: dict = {}
        if date_from:
            rng["$gte"] = date_from
        if date_to:
            rng["$lte"] = date_to
        q["trade_date"] = rng
    return q


def _d(s: str) -> datetime:
    return datetime.strptime(s, "%Y-%m-%d")


async def _load(q: dict) -> list[Trade]:
    docs = await db.trades.find(q, {"_id": 0}).sort([("trade_date", -1), ("created_at", -1)]).to_list(10000)
    trades = []
    for d in docs:
        if isinstance(d.get("created_at"), datetime) and d["created_at"].tzinfo is None:
            d["created_at"] = d["created_at"].replace(tzinfo=timezone.utc)
        d.pop("user_id", None)
        trades.append(Trade(**d))
    return trades


async def _flag_wash_sales(user_id: str, trades: list[Trade]) -> list[Trade]:
    """Flag losing trades with another same-ticker trade within ±30 days (possible wash sale).
    Checked against ALL of the user's trades, not just the filtered set."""
    losers = [t for t in trades if t.net_pl < 0]
    if not losers:
        return trades
    tickers = list({t.ticker for t in losers})
    all_docs = await db.trades.find(
        {"user_id": user_id, "ticker": {"$in": tickers}}, {"_id": 0, "id": 1, "ticker": 1, "trade_date": 1}
    ).to_list(10000)
    by_ticker: dict[str, list[dict]] = defaultdict(list)
    for d in all_docs:
        by_ticker[d["ticker"]].append(d)
    for t in losers:
        day = _d(t.trade_date)
        related = sorted(
            o["trade_date"] for o in by_ticker[t.ticker]
            if o["id"] != t.id and abs((_d(o["trade_date"]) - day).days) <= WASH_WINDOW_DAYS
        )
        if related:
            t.wash_sale_flag = True
            t.wash_sale_suggested = round(-t.net_pl, 2)
            t.wash_sale_related = related
    return trades


def _week_start(s: str) -> str:
    d = _d(s)
    return (d - timedelta(days=d.weekday())).strftime("%Y-%m-%d")


def _stats(trades: list[Trade]) -> LedgerStats:
    today = today_iso()
    nets = [t.net_pl for t in trades]
    winners = [n for n in nets if n > 0]
    losers = [n for n in nets if n < 0]
    monthly: dict[str, list[float]] = defaultdict(list)
    weekly: dict[str, list[float]] = defaultdict(list)
    daily: dict[str, float] = defaultdict(float)
    for t in trades:
        monthly[t.trade_date[:7]].append(t.net_pl)
        weekly[_week_start(t.trade_date)].append(t.net_pl)
        daily[t.trade_date] += t.net_pl
    equity, cum = [], 0.0
    for day in sorted(daily):
        cum += daily[day]
        equity.append(EquityPoint(date=day, net_pl=round(daily[day], 2), cumulative=round(cum, 2)))
    gross_win, gross_loss = sum(winners), -sum(losers)
    r2 = lambda x: round(x, 2)  # noqa: E731
    return LedgerStats(
        total_trades=len(trades),
        wins=len(winners),
        losses=len(losers),
        win_rate=r2(len(winners) / len(trades) * 100) if trades else 0,
        avg_winner=r2(gross_win / len(winners)) if winners else 0,
        avg_loser=r2(-gross_loss / len(losers)) if losers else 0,
        largest_gain=r2(max(winners)) if winners else 0,
        largest_loss=r2(min(losers)) if losers else 0,
        total_gross_pl=r2(sum(t.gross_pl for t in trades)),
        total_fees=r2(sum(t.fees for t in trades)),
        total_net_pl=r2(sum(nets)),
        total_realized=r2(sum(t.realized_gain_loss for t in trades)),
        total_wash_adjustment=r2(sum(t.wash_sale_adjustment for t in trades)),
        total_adjusted_realized=r2(sum(t.adjusted_realized for t in trades)),
        profit_factor=r2(gross_win / gross_loss) if gross_loss > 0 else None,
        week_net_pl=r2(sum(weekly.get(_week_start(today), []))),
        month_net_pl=r2(sum(monthly.get(today[:7], []))),
        today=today,
        monthly=[Bucket(period=k, net_pl=r2(sum(v)), trades=len(v)) for k, v in sorted(monthly.items())],
        weekly=[Bucket(period=k, net_pl=r2(sum(v)), trades=len(v)) for k, v in sorted(weekly.items())],
        equity=equity,
        wash_sale_flags=sum(1 for t in trades if t.wash_sale_flag),
    )


FilterArgs = dict


def filter_args(
    ticker: Optional[str] = Query(None),
    setup: Optional[str] = Query(None),
    tag: Optional[str] = Query(None),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
) -> FilterArgs:
    return {"ticker": ticker, "setup": setup, "tag": tag, "date_from": date_from, "date_to": date_to}


async def _filtered(user_id: str, f: FilterArgs) -> list[Trade]:
    trades = await _load(_filters(user_id, **f))
    return await _flag_wash_sales(user_id, trades)


@router.get("/trades", response_model=list[Trade])
async def list_trades(f: FilterArgs = Depends(filter_args), user: dict = Depends(require_user)):
    return await _filtered(user["user_id"], f)


@router.get("/trades/stats", response_model=LedgerStats)
async def trade_stats(f: FilterArgs = Depends(filter_args), user: dict = Depends(require_user)):
    return _stats(await _filtered(user["user_id"], f))


@router.get("/trades/meta", response_model=LedgerMeta)
async def trade_meta(user: dict = Depends(require_user)):
    uid = user["user_id"]
    setups = [s for s in await db.trades.distinct("setup_type", {"user_id": uid}) if s]
    tags = [t for t in await db.trades.distinct("tags", {"user_id": uid}) if t]
    tickers = sorted(await db.trades.distinct("ticker", {"user_id": uid}))
    merge = lambda base, extra: base + sorted(x for x in extra if x not in base)  # noqa: E731
    return LedgerMeta(setup_types=merge(DEFAULT_SETUPS, setups), tags=merge(DEFAULT_TAGS, tags), tickers=tickers)


@router.post("/trades", response_model=Trade, status_code=201)
async def create_trade(body: TradeIn, user: dict = Depends(require_user)):
    trade = Trade(**body.model_dump(), **_compute(body))
    doc = trade.model_dump(exclude={"wash_sale_flag", "wash_sale_suggested", "wash_sale_related"})
    await db.trades.insert_one({**doc, "user_id": user["user_id"]})
    return (await _flag_wash_sales(user["user_id"], [trade]))[0]


@router.put("/trades/{id}", response_model=Trade)
async def update_trade(id: str, body: TradeIn, user: dict = Depends(require_user)):
    update = {**body.model_dump(), **_compute(body)}
    res = await db.trades.update_one({"id": id, "user_id": user["user_id"]}, {"$set": update})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Trade not found")
    return (await _flag_wash_sales(user["user_id"], await _load({"id": id, "user_id": user["user_id"]})))[0]


@router.delete("/trades/{id}", status_code=204)
async def delete_trade(id: str, user: dict = Depends(require_user)):
    res = await db.trades.delete_one({"id": id, "user_id": user["user_id"]})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Trade not found")


EXPORT_COLS = [
    ("Trade Date", "trade_date"), ("Ticker", "ticker"), ("Side", "side"), ("Entry Price", "entry_price"),
    ("Exit Price", "exit_price"), ("Shares", "shares"), ("Gross P/L", "gross_pl"), ("Fees", "fees"),
    ("Net P/L", "net_pl"), ("Return %", "return_pct"), ("Realized Gain/Loss", "realized_gain_loss"),
    ("Wash Sale Adjustment", "wash_sale_adjustment"), ("Adjusted Realized", "adjusted_realized"),
    ("Possible Wash Sale", "wash_sale_flag"), ("Setup Type", "setup_type"), ("Tags", "tags"), ("Notes", "notes"),
]


def _row(t: Trade) -> list:
    d = t.model_dump()
    out = []
    for _, k in EXPORT_COLS:
        v = d[k]
        if k == "tags":
            v = ", ".join(v)
        elif k == "wash_sale_flag":
            v = "Yes" if v else ""
        elif isinstance(v, float):
            v = round(v, 4)
        out.append(v)
    return out


@router.get("/trades/export")
async def export_trades(
    format: str = Query("csv", pattern="^(csv|xlsx)$"),
    f: FilterArgs = Depends(filter_args),
    user: dict = Depends(require_user),
):
    trades = await _filtered(user["user_id"], f)
    stamp = today_iso()
    if format == "csv":
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow([c for c, _ in EXPORT_COLS])
        for t in trades:
            w.writerow(_row(t))
        return StreamingResponse(
            iter([buf.getvalue()]), media_type="text/csv",
            headers={"Content-Disposition": f'attachment; filename="trade-ledger-{stamp}.csv"'},
        )
    wb = Workbook()
    ws = wb.active
    ws.title = "Trade Ledger"
    ws.append([c for c, _ in EXPORT_COLS])
    for cell in ws[1]:
        cell.font = Font(bold=True)
    for t in trades:
        ws.append(_row(t))
    s = _stats(trades)
    summary = wb.create_sheet("Summary")
    for label, val in [
        ("Total Trades", s.total_trades), ("Win Rate %", s.win_rate), ("Average Winner", s.avg_winner),
        ("Average Loser", s.avg_loser), ("Largest Gain", s.largest_gain), ("Largest Loss", s.largest_loss),
        ("Total Gross P/L", s.total_gross_pl), ("Total Fees", s.total_fees), ("Total Net P/L", s.total_net_pl),
        ("Total Realized", s.total_realized), ("Total Wash Sale Adj.", s.total_wash_adjustment),
        ("Total Adjusted Realized", s.total_adjusted_realized),
    ]:
        summary.append([label, val])
    summary.append([])
    summary.append(["Month", "Net P/L", "Trades"])
    for b in s.monthly:
        summary.append([b.period, b.net_pl, b.trades])
    out = io.BytesIO()
    wb.save(out)
    out.seek(0)
    return StreamingResponse(
        out, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="trade-ledger-{stamp}.xlsx"'},
    )
