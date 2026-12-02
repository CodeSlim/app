"""Trade ledger: per-user CRUD, stats, wash-sale flags and CSV/Excel export."""

import csv
import io
import json
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Query, Response, UploadFile
from fastapi.responses import StreamingResponse
from openpyxl import Workbook
from openpyxl.styles import Font
from pydantic import ValidationError

from clerk_auth import require_user
from lib import broker_import
from lib.dates import today_iso
from lib.db import db
from models.trade import (
    Bucket, CloseRequest, CloseResult, EquityPoint, GroupPerf, ImportCommit, ImportMapping, ImportPreview,
    ImportPreviewTrade, ImportResult, LedgerMeta, LedgerStats, PriceUpdate, Trade, TradeIn,
)
from routers import sheet_sync

router = APIRouter()

DEFAULT_SETUPS = ["Breakout", "Pullback", "Momentum", "Reversal", "Gap & Go", "VWAP", "Other"]
DEFAULT_TAGS = ["Breakout", "Pullback", "Gap-Up", "News Catalyst", "Swing Trade", "Momentum"]
WASH_WINDOW_DAYS = 30


def _compute(t: TradeIn) -> dict:
    direction = 1 if t.side == "long" else -1
    cost = t.entry_price * t.shares
    if t.status == "open":
        unreal = None if t.current_price is None else (t.current_price - t.entry_price) * t.shares * direction
        return {
            "gross_pl": 0, "net_pl": 0, "return_pct": 0, "realized_gain_loss": 0, "adjusted_realized": 0,
            "unrealized_pl": None if unreal is None else round(unreal, 4),
            "unrealized_pct": None if unreal is None or not cost else round(unreal / cost * 100, 4),
            "market_value": None if t.current_price is None else round(t.current_price * t.shares, 4),
        }
    gross = (t.exit_price - t.entry_price) * t.shares * direction  # type: ignore[operator]
    net = gross - t.fees
    realized = t.realized_override if t.realized_override is not None else net
    return {
        "gross_pl": round(gross, 4),
        "net_pl": round(net, 4),
        "return_pct": round(net / cost * 100, 4) if cost else 0,
        "realized_gain_loss": round(realized, 4),
        "adjusted_realized": round(realized + t.wash_sale_adjustment, 4),
        "unrealized_pl": None, "unrealized_pct": None, "market_value": None,
    }


def _filters(user_id: str, ticker: Optional[str], setup: Optional[str], tag: Optional[str],
             date_from: Optional[str], date_to: Optional[str], status: Optional[str] = None) -> dict:
    q: dict = {"user_id": user_id}
    if status == "open":
        q["status"] = "open"
    elif status == "closed":
        q["status"] = {"$ne": "open"}  # older records have no status → closed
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
    losers = [t for t in trades if t.status == "closed" and t.net_pl < 0]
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


def _groups(pairs: list[tuple[str, float]]) -> list[GroupPerf]:
    acc: dict[str, list[float]] = defaultdict(list)
    for name, net in pairs:
        acc[name].append(net)
    out = []
    for name, nets in acc.items():
        w, lo = sum(1 for n in nets if n > 0), sum(1 for n in nets if n < 0)
        out.append(GroupPerf(name=name, trades=len(nets), wins=w, losses=lo, win_rate=round(w / len(nets) * 100, 2),
                             net_pl=round(sum(nets), 2), avg_pl=round(sum(nets) / len(nets), 2)))
    return sorted(out, key=lambda g: g.net_pl, reverse=True)


def _stats(all_trades: list[Trade]) -> LedgerStats:
    """Realized metrics use CLOSED trades only; open positions feed the unrealized fields."""
    today = today_iso()
    trades = [t for t in all_trades if t.status == "closed"]
    opens = [t for t in all_trades if t.status == "open"]
    priced = [t for t in opens if t.unrealized_pl is not None]
    nets = [t.net_pl for t in trades]
    winners = [n for n in nets if n > 0]
    losers = [n for n in nets if n < 0]
    monthly: dict[str, list[float]] = defaultdict(list)
    weekly: dict[str, list[float]] = defaultdict(list)
    daily: dict[str, float] = defaultdict(float)
    daily_n: dict[str, int] = defaultdict(int)
    for t in trades:
        monthly[t.trade_date[:7]].append(t.net_pl)
        weekly[_week_start(t.trade_date)].append(t.net_pl)
        daily[t.trade_date] += t.net_pl
        daily_n[t.trade_date] += 1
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
        daily=[Bucket(period=k, net_pl=r2(v), trades=daily_n[k]) for k, v in sorted(daily.items())],
        equity=equity,
        wash_sale_flags=sum(1 for t in trades if t.wash_sale_flag),
        by_setup=_groups([(t.setup_type or "Unspecified", t.net_pl) for t in trades]),
        by_tag=_groups([(tag, t.net_pl) for t in trades for tag in t.tags]),
        open_positions=len(opens),
        open_priced=len(priced),
        open_cost_basis=r2(sum(t.entry_price * t.shares for t in opens)),
        open_market_value=r2(sum(t.market_value or 0 for t in priced)),
        total_unrealized_pl=r2(sum(t.unrealized_pl or 0 for t in priced)),
    )


FilterArgs = dict


def filter_args(
    ticker: Optional[str] = Query(None),
    setup: Optional[str] = Query(None),
    tag: Optional[str] = Query(None),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    status: Optional[str] = Query(None, pattern="^(open|closed)$"),
) -> FilterArgs:
    return {"ticker": ticker, "setup": setup, "tag": tag, "date_from": date_from, "date_to": date_to, "status": status}


async def _filtered(user_id: str, f: FilterArgs) -> list[Trade]:
    trades = await _load(_filters(user_id, **f))
    return await _flag_wash_sales(user_id, trades)


@router.get("/trades", response_model=list[Trade])
async def list_trades(f: FilterArgs = Depends(filter_args), user: dict = Depends(require_user)):
    return await _filtered(user["user_id"], f)


@router.get("/trades/stats", response_model=LedgerStats)
async def trade_stats(f: FilterArgs = Depends(filter_args), user: dict = Depends(require_user)):
    # Realized stats honour every filter; open positions are always "now", so the date range doesn't apply to them.
    closed = await _filtered(user["user_id"], {**f, "status": "closed"})
    opens = await _load(_filters(user["user_id"], **{**f, "status": "open", "date_from": None, "date_to": None}))
    return _stats(closed + opens)


@router.get("/trades/meta", response_model=LedgerMeta)
async def trade_meta(user: dict = Depends(require_user)):
    uid = user["user_id"]
    setups = [s for s in await db.trades.distinct("setup_type", {"user_id": uid}) if s]
    tags = [t for t in await db.trades.distinct("tags", {"user_id": uid}) if t]
    tickers = sorted(await db.trades.distinct("ticker", {"user_id": uid}))
    merge = lambda base, extra: base + sorted(x for x in extra if x not in base)  # noqa: E731
    return LedgerMeta(setup_types=merge(DEFAULT_SETUPS, setups), tags=merge(DEFAULT_TAGS, tags), tickers=tickers)


@router.post("/trades", response_model=Trade, status_code=201)
async def create_trade(body: TradeIn, background: BackgroundTasks, user: dict = Depends(require_user)):
    trade = Trade(**body.model_dump(), **_compute(body))
    doc = trade.model_dump(exclude={"wash_sale_flag", "wash_sale_suggested", "wash_sale_related"})
    await db.trades.insert_one({**doc, "user_id": user["user_id"]})
    background.add_task(sheet_sync.after_change, user["user_id"])
    return (await _flag_wash_sales(user["user_id"], [trade]))[0]


@router.put("/trades/{id}", response_model=Trade)
async def update_trade(id: str, body: TradeIn, background: BackgroundTasks, user: dict = Depends(require_user)):
    update = {**body.model_dump(), **_compute(body)}
    res = await db.trades.update_one({"id": id, "user_id": user["user_id"]}, {"$set": update})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Trade not found")
    background.add_task(sheet_sync.after_change, user["user_id"])
    return (await _flag_wash_sales(user["user_id"], await _load({"id": id, "user_id": user["user_id"]})))[0]


@router.delete("/trades/{id}", status_code=204)
async def delete_trade(id: str, background: BackgroundTasks, user: dict = Depends(require_user)):
    res = await db.trades.delete_one({"id": id, "user_id": user["user_id"]})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Trade not found")
    await db.trade_images.delete_one({"trade_id": id, "user_id": user["user_id"]})
    background.add_task(sheet_sync.after_change, user["user_id"])


# ---------- open positions ----------
async def _open_trade(id: str, user_id: str) -> Trade:
    found = await _load({"id": id, "user_id": user_id})
    if not found:
        raise HTTPException(status_code=404, detail="Trade not found")
    if found[0].status != "open":
        raise HTTPException(status_code=400, detail="This trade is already closed")
    return found[0]


def _input_of(t: Trade, **changes) -> TradeIn:
    return TradeIn(**{**t.model_dump(include=set(TradeIn.model_fields)), **changes})


@router.patch("/trades/{id}/price", response_model=Trade)
async def update_price(id: str, body: PriceUpdate, background: BackgroundTasks, user: dict = Depends(require_user)):
    t = await _open_trade(id, user["user_id"])
    new = _input_of(t, current_price=body.current_price)
    await db.trades.update_one({"id": id, "user_id": user["user_id"]}, {"$set": {"current_price": body.current_price, **_compute(new)}})
    background.add_task(sheet_sync.after_change, user["user_id"])
    return (await _load({"id": id, "user_id": user["user_id"]}))[0]


@router.post("/trades/{id}/close", response_model=CloseResult)
async def close_position(id: str, body: CloseRequest, background: BackgroundTasks, user: dict = Depends(require_user)):
    """Close all or part of an open position. The closed part becomes a CLOSED trade (realized);
    any remainder stays OPEN with its share of the entry fees."""
    uid = user["user_id"]
    t = await _open_trade(id, uid)
    if body.shares > t.shares + 1e-9:
        raise HTTPException(status_code=422, detail=f"Only {t.shares:g} shares are open")
    full = abs(body.shares - t.shares) < 1e-9
    entry_fee_part = t.fees * (1 if full else body.shares / t.shares)
    closed_in = _input_of(
        t, status="closed", exit_price=body.exit_price, shares=body.shares, trade_date=body.close_date,
        opened_date=t.opened_date or t.trade_date, fees=round(entry_fee_part + body.fees, 2), current_price=None,
    )
    if full:  # the open record itself becomes the closed trade (keeps its screenshot)
        await db.trades.update_one({"id": id, "user_id": uid}, {"$set": {**closed_in.model_dump(), **_compute(closed_in)}})
        closed = (await _load({"id": id, "user_id": uid}))[0]
        remaining = None
    else:
        closed_t = Trade(**closed_in.model_dump(), **_compute(closed_in))
        await db.trades.insert_one({**closed_t.model_dump(exclude={"wash_sale_flag", "wash_sale_suggested", "wash_sale_related"}),
                                    "has_screenshot": False, "user_id": uid})
        rest = _input_of(t, shares=round(t.shares - body.shares, 6), fees=round(t.fees - entry_fee_part, 2),
                         opened_date=t.opened_date or t.trade_date)
        await db.trades.update_one({"id": id, "user_id": uid}, {"$set": {**rest.model_dump(), **_compute(rest)}})
        closed = closed_t
        remaining = (await _load({"id": id, "user_id": uid}))[0]
    background.add_task(sheet_sync.after_change, uid)
    closed = (await _flag_wash_sales(uid, [closed]))[0]
    return CloseResult(closed=closed, remaining=remaining)


# ---------- chart screenshot (one per trade) ----------
IMAGE_TYPES = {"image/png", "image/jpeg", "image/webp", "image/gif"}
MAX_IMAGE_BYTES = 8 * 1024 * 1024


async def _own_trade(id: str, user_id: str) -> None:
    if not await db.trades.find_one({"id": id, "user_id": user_id}, {"_id": 1}):
        raise HTTPException(status_code=404, detail="Trade not found")


@router.put("/trades/{id}/screenshot", response_model=Trade)
async def upload_screenshot(id: str, file: UploadFile = File(...), user: dict = Depends(require_user)):
    await _own_trade(id, user["user_id"])
    if file.content_type not in IMAGE_TYPES:
        raise HTTPException(status_code=415, detail="Upload a PNG, JPG, WEBP or GIF image")
    data = await file.read(MAX_IMAGE_BYTES + 1)
    if len(data) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail="Image must be 8 MB or smaller")
    await db.trade_images.update_one(
        {"trade_id": id, "user_id": user["user_id"]},
        {"$set": {"trade_id": id, "user_id": user["user_id"], "content_type": file.content_type, "data": data,
                  "size": len(data), "uploaded_at": datetime.now(timezone.utc)}},
        upsert=True,
    )
    await db.trades.update_one({"id": id}, {"$set": {"has_screenshot": True}})
    return (await _flag_wash_sales(user["user_id"], await _load({"id": id, "user_id": user["user_id"]})))[0]


@router.get("/trades/{id}/screenshot")
async def get_screenshot(id: str, user: dict = Depends(require_user)):
    doc = await db.trade_images.find_one({"trade_id": id, "user_id": user["user_id"]})
    if not doc:
        raise HTTPException(status_code=404, detail="No screenshot")
    return Response(content=bytes(doc["data"]), media_type=doc["content_type"], headers={"Cache-Control": "private, max-age=300"})


@router.delete("/trades/{id}/screenshot", response_model=Trade)
async def delete_screenshot(id: str, user: dict = Depends(require_user)):
    await _own_trade(id, user["user_id"])
    await db.trade_images.delete_one({"trade_id": id, "user_id": user["user_id"]})
    await db.trades.update_one({"id": id}, {"$set": {"has_screenshot": False}})
    return (await _flag_wash_sales(user["user_id"], await _load({"id": id, "user_id": user["user_id"]})))[0]


# ---------- broker CSV import ----------
MAX_CSV_BYTES = 5 * 1024 * 1024


def _r4(v: Optional[float]) -> float:
    return -1.0 if v is None else round(v, 4)


def _dupe_key(t: TradeIn) -> tuple:
    return (t.trade_date, t.ticker, t.side, t.status, _r4(t.entry_price), _r4(t.exit_price), _r4(t.shares))


async def _existing_keys(user_id: str) -> set[tuple]:
    docs = await db.trades.find(
        {"user_id": user_id},
        {"_id": 0, "trade_date": 1, "ticker": 1, "side": 1, "status": 1, "entry_price": 1, "exit_price": 1, "shares": 1},
    ).to_list(20000)
    return {(d["trade_date"], d["ticker"], d.get("side", "long"), d.get("status", "closed"), _r4(d["entry_price"]),
             _r4(d.get("exit_price")), _r4(d["shares"])) for d in docs}


@router.post("/trades/import/preview", response_model=ImportPreview)
async def import_preview(file: UploadFile = File(...), mapping: Optional[str] = Form(None), user: dict = Depends(require_user)):
    raw = await file.read(MAX_CSV_BYTES + 1)
    if len(raw) > MAX_CSV_BYTES:
        raise HTTPException(status_code=413, detail="CSV must be 5 MB or smaller")
    m = None
    if mapping:
        try:
            m = ImportMapping(**json.loads(mapping))
        except (ValueError, ValidationError):
            raise HTTPException(status_code=422, detail="Invalid column mapping")
    result = broker_import.parse(raw, m)
    keys = await _existing_keys(user["user_id"])
    result["trades"] = [ImportPreviewTrade(**t.model_dump(), duplicate=_dupe_key(t) in keys) for t in result["trades"]]
    return ImportPreview(**result)


@router.post("/trades/import/commit", response_model=ImportResult)
async def import_commit(body: ImportCommit, background: BackgroundTasks, user: dict = Depends(require_user)):
    keys = await _existing_keys(user["user_id"])
    docs, dupes = [], 0
    for t in body.trades:
        k = _dupe_key(t)
        if k in keys:
            dupes += 1
            continue
        keys.add(k)
        trade = Trade(**t.model_dump(), **_compute(t))
        docs.append({**trade.model_dump(exclude={"wash_sale_flag", "wash_sale_suggested", "wash_sale_related"}),
                     "user_id": user["user_id"]})
    if docs:
        await db.trades.insert_many(docs)
        background.add_task(sheet_sync.after_change, user["user_id"])
    return ImportResult(inserted=len(docs), duplicates_skipped=dupes)


EXPORT_COLS = [
    ("Trade Date", "trade_date"), ("Status", "status"), ("Ticker", "ticker"), ("Side", "side"), ("Opened", "opened_date"),
    ("Entry Price", "entry_price"), ("Exit Price", "exit_price"), ("Shares", "shares"), ("Gross P/L", "gross_pl"),
    ("Fees", "fees"), ("Net P/L", "net_pl"), ("Return %", "return_pct"), ("Realized Gain/Loss", "realized_gain_loss"),
    ("Wash Sale Adjustment", "wash_sale_adjustment"), ("Adjusted Realized", "adjusted_realized"),
    ("Current Price", "current_price"), ("Unrealized P/L", "unrealized_pl"),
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
        elif v is None:
            v = ""
        elif k == "status":
            v = v.upper()
        elif k in {"gross_pl", "net_pl", "return_pct", "realized_gain_loss", "adjusted_realized"} and d["status"] == "open":
            v = ""  # not realized yet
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
        ("Open Positions", s.open_positions), ("Open Cost Basis", s.open_cost_basis),
        ("Open Market Value (priced)", s.open_market_value), ("Total Unrealized P/L", s.total_unrealized_pl),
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
