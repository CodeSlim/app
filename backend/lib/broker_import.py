"""Parse broker CSV exports (Webull, Schwab, thinkorswim, or any mapped CSV) into finished trades.

Executions (separate buys/sells) are paired per ticker from flat → flat into one trade with
average entry/exit; files with one row per finished trade map straight across."""

import csv
import io
import re
from dataclasses import dataclass
from datetime import datetime
from typing import Optional

from models.trade import ImportMapping, TradeIn


@dataclass
class Fill:
    dt: datetime
    order: int
    symbol: str
    side: str  # buy | sell
    qty: float
    price: float
    fees: float


def num(v: Optional[str]) -> Optional[float]:
    if v is None:
        return None
    s = str(v).strip()
    if not s or s in {"-", "--"}:
        return None
    neg = s.startswith("(") and s.endswith(")")
    s = re.sub(r"[$,@()\s+]", "", s)
    try:
        n = float(s)
    except ValueError:
        return None
    return -n if neg else n


_DATE_ISO = re.compile(r"(\d{4})-(\d{1,2})-(\d{1,2})")
_DATE_US = re.compile(r"(\d{1,2})/(\d{1,2})/(\d{2,4})")
_TIME = re.compile(r"(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?")


def parse_dt(v: Optional[str]) -> Optional[datetime]:
    if not v:
        return None
    s = str(v).strip()
    m = _DATE_ISO.search(s)
    if m:
        y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
    else:
        m = _DATE_US.search(s)
        if not m:
            return None
        mo, d, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
        if y < 100:
            y += 2000
    h = mi = sec = 0
    t = _TIME.search(s[m.end():])
    if t:
        h, mi, sec = int(t.group(1)), int(t.group(2)), int(t.group(3) or 0)
        ap = (t.group(4) or "").lower()
        if ap == "pm" and h < 12:
            h += 12
        if ap == "am" and h == 12:
            h = 0
    try:
        return datetime(y, mo, d, h, mi, sec)
    except ValueError:
        return None


def read_rows(raw: bytes) -> list[list[str]]:
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw.decode("latin-1")
    return [[c.strip() for c in row] for row in csv.reader(io.StringIO(text))]


def _norm(h: str) -> str:
    return re.sub(r"\s+", " ", h.strip().lower())


FORMATS = {
    "webull": {"symbol", "side", "status", "filled", "avg price"},
    "schwab": {"date", "action", "symbol", "quantity", "price"},
    "thinkorswim": {"exec time", "side", "qty", "symbol", "price"},
}
LABELS = {"webull": "Webull", "schwab": "Schwab", "thinkorswim": "thinkorswim", "generic": "CSV"}


def detect(rows: list[list[str]]) -> tuple[str, int]:
    """Return (format, header_row_index). Unknown → ("generic", first plausible header row)."""
    for i, row in enumerate(rows[:400]):
        cols = {_norm(c) for c in row if c}
        for fmt, need in FORMATS.items():
            if need <= cols:
                return fmt, i
    for i, row in enumerate(rows[:20]):
        if sum(1 for c in row if c) >= 3:
            return "generic", i
    return "generic", 0


def _table(rows: list[list[str]], hi: int) -> tuple[list[str], list[dict[str, str]]]:
    headers = rows[hi]
    out = []
    for row in rows[hi + 1:]:
        if not any(row):
            if out:
                break  # end of section (thinkorswim statements have several)
            continue
        if len(row) < 2:
            break
        out.append({headers[j]: (row[j] if j < len(row) else "") for j in range(len(headers))})
    return headers, out


def _get(r: dict[str, str], *names: str) -> str:
    low = {_norm(k): v for k, v in r.items()}
    for n in names:
        if n in low and low[n] != "":
            return low[n]
    return ""


def _fills_known(fmt: str, recs: list[dict[str, str]]) -> tuple[list[Fill], int]:
    fills, skipped = [], 0
    for i, r in enumerate(recs):
        if fmt == "webull":
            if _get(r, "status").lower() not in {"filled", "partially filled"}:
                skipped += 1
                continue
            side = _get(r, "side").lower()
            qty = num(_get(r, "filled", "total qty"))
            price = num(_get(r, "avg price", "price"))
            dt = parse_dt(_get(r, "filled time", "placed time"))
            sym, fees = _get(r, "symbol"), 0.0
        elif fmt == "schwab":
            action = _get(r, "action").lower()
            side = "sell" if "sell" in action else "buy" if ("buy" in action or "cover" in action) else ""
            qty, price = num(_get(r, "quantity")), num(_get(r, "price"))
            dt, sym = parse_dt(_get(r, "date")), _get(r, "symbol")
            fees = abs(num(_get(r, "fees & comm", "fees & commissions", "fees")) or 0)
        else:  # thinkorswim
            if _get(r, "type").upper() not in {"", "STOCK", "ETF"}:
                skipped += 1
                continue
            side = _get(r, "side").lower()
            qty, price = num(_get(r, "qty")), num(_get(r, "price", "net price"))
            dt, sym, fees = parse_dt(_get(r, "exec time")), _get(r, "symbol"), 0.0
        side = "buy" if side.startswith("buy") else "sell" if side.startswith("sell") or side == "short" else ""
        if not (side and qty and price and dt and sym):
            skipped += 1
            continue
        fills.append(Fill(dt, i, sym.upper(), side, abs(qty), abs(price), fees))
    return fills, skipped


def _fills_mapped(m: ImportMapping, recs: list[dict[str, str]]) -> tuple[list[Fill], int]:
    fills, skipped = [], 0
    for i, r in enumerate(recs):
        side_raw = r.get(m.side or "", "").lower()
        qty = num(r.get(m.qty or ""))
        side = "sell" if ("sell" in side_raw or side_raw in {"s", "sld"}) else "buy" if ("buy" in side_raw or side_raw in {"b", "bot"}) else ""
        if not side and qty is not None:
            side = "sell" if qty < 0 else "buy"
        price, dt, sym = num(r.get(m.price or "")), parse_dt(r.get(m.date)), r.get(m.symbol, "")
        fees = abs(num(r.get(m.fees or "")) or 0)
        if not (side and qty and price and dt and sym):
            skipped += 1
            continue
        fills.append(Fill(dt, i, sym.upper(), side, abs(qty), abs(price), fees))
    return fills, skipped


def _orient(fills: list[Fill]) -> list[Fill]:
    """Most brokers export newest first; when rows share a timestamp (date-only files), keep chronological order."""
    if len(fills) > 1 and fills[0].dt > fills[-1].dt:
        for f in fills:
            f.order = -f.order
    elif len(fills) > 1 and fills[0].dt == fills[-1].dt and fills[0].side == "sell" and fills[-1].side == "buy":
        for f in fills:
            f.order = -f.order
    return fills


def pair_fills(fills: list[Fill], source: str) -> tuple[list[TradeIn], list[str]]:
    """Flat → flat round trips per ticker. Returns (trades, open positions left)."""
    fills = _orient(fills)
    trades: list[TradeIn] = []
    open_left: list[str] = []
    by_sym: dict[str, list[Fill]] = {}
    for f in fills:
        by_sym.setdefault(f.symbol, []).append(f)
    for sym, fs in by_sym.items():
        fs.sort(key=lambda f: (f.dt, f.order))
        pos, side = 0.0, "long"
        o_qty = o_cost = c_qty = c_proc = o_fees = c_fees = 0.0
        first_dt = last_close = None
        for f in fs:
            rem, fps = f.qty, (f.fees / f.qty if f.qty else 0)
            while rem > 1e-9:
                if pos <= 1e-9:
                    side = "long" if f.side == "buy" else "short"
                    pos = o_qty = o_cost = c_qty = c_proc = o_fees = c_fees = 0.0
                    first_dt, last_close = f.dt, None
                opening = (side == "long") == (f.side == "buy")
                if opening:
                    o_qty += rem
                    o_cost += rem * f.price
                    o_fees += fps * rem
                    pos += rem
                    rem = 0
                else:
                    q = min(rem, pos)
                    c_qty += q
                    c_proc += q * f.price
                    c_fees += fps * q
                    pos -= q
                    rem -= q
                    last_close = f.dt
                    if pos <= 1e-9:
                        pos = 0
                        trades.append(TradeIn(
                            trade_date=f.dt.strftime("%Y-%m-%d"), ticker=sym, side=side,  # type: ignore[arg-type]
                            entry_price=round(o_cost / o_qty, 4), exit_price=round(c_proc / c_qty, 4),
                            opened_date=first_dt.strftime("%Y-%m-%d") if first_dt else None,
                            shares=round(c_qty, 4), fees=round(o_fees + c_fees, 2), notes=f"Imported from {source} CSV",
                        ))
        if pos > 1e-9 and first_dt:
            avg_entry = round(o_cost / o_qty, 4)
            opened = first_dt.strftime("%Y-%m-%d")
            if c_qty > 1e-9 and last_close:  # partly sold: that part is realized
                trades.append(TradeIn(
                    trade_date=last_close.strftime("%Y-%m-%d"), ticker=sym, side=side,  # type: ignore[arg-type]
                    entry_price=avg_entry, exit_price=round(c_proc / c_qty, 4), opened_date=opened,
                    shares=round(c_qty, 4), fees=round(o_fees * c_qty / o_qty + c_fees, 2), notes=f"Imported from {source} CSV",
                ))
            trades.append(TradeIn(
                trade_date=opened, ticker=sym, side=side, status="open", entry_price=avg_entry,  # type: ignore[arg-type]
                opened_date=opened, shares=round(pos, 4), fees=round(o_fees * pos / o_qty, 2),
                notes=f"Imported from {source} CSV (still open)",
            ))
            open_left.append(f"{sym} {side} {pos:g} sh")
    trades.sort(key=lambda t: t.trade_date, reverse=True)
    return trades, open_left


def _trades_mapped(m: ImportMapping, recs: list[dict[str, str]]) -> tuple[list[TradeIn], int]:
    out, skipped = [], 0
    for r in recs:
        dt, sym = parse_dt(r.get(m.date)), r.get(m.symbol, "")
        entry, exit_, shares = num(r.get(m.entry or "")), num(r.get(m.exit or "")), num(r.get(m.shares or ""))
        fees = abs(num(r.get(m.fees or "")) or 0)
        side_raw = r.get(m.side or "", "").lower()
        if not (dt and sym and entry and exit_ is not None and shares):
            skipped += 1
            continue
        try:
            out.append(TradeIn(
                trade_date=dt.strftime("%Y-%m-%d"), ticker=sym, side="short" if "short" in side_raw else "long",
                entry_price=abs(entry), exit_price=abs(exit_), shares=abs(shares), fees=round(fees, 2),
                notes="Imported from CSV",
            ))
        except ValueError:
            skipped += 1
    return out, skipped


def guess_mapping(headers: list[str]) -> ImportMapping | None:
    """Best-effort column guesses for an unknown CSV (user confirms in the UI)."""
    low = {_norm(h): h for h in headers if h}

    def find(*keys: str) -> Optional[str]:
        for k in keys:
            for n, h in low.items():
                if k in n:
                    return h
        return None

    date, sym = find("date", "time"), find("symbol", "ticker")
    if not (date and sym):
        return None
    entry, exit_ = find("entry", "open price", "buy price", "cost basis per"), find("exit", "close price", "sell price")
    if entry and exit_:
        return ImportMapping(kind="trades", date=date, symbol=sym, entry=entry, exit=exit_,
                             shares=find("shares", "quantity", "qty", "size"), fees=find("fee", "comm"), side=find("side", "direction"))
    return ImportMapping(kind="fills", date=date, symbol=sym, side=find("side", "action", "type", "b/s"),
                         qty=find("quantity", "qty", "shares", "filled"), price=find("avg price", "price", "fill"),
                         fees=find("fee", "comm"))


def parse(raw: bytes, mapping: ImportMapping | None):
    """Returns dict(format, headers, needs_mapping, guess, trades, open_positions, skipped)."""
    rows = read_rows(raw)
    fmt, hi = detect(rows)
    if not rows:
        return {"format": "generic", "headers": [], "needs_mapping": True, "guess": None, "trades": [], "open_positions": [], "skipped": 0}
    headers, recs = _table(rows, hi)
    if fmt != "generic" and mapping is None:
        fills, skipped = _fills_known(fmt, recs)
        trades, open_left = pair_fills(fills, LABELS[fmt])
        return {"format": fmt, "headers": headers, "needs_mapping": False, "guess": None, "trades": trades,
                "open_positions": open_left, "skipped": skipped}
    if mapping is None:
        return {"format": "generic", "headers": headers, "needs_mapping": True, "guess": guess_mapping(headers),
                "trades": [], "open_positions": [], "skipped": 0}
    if mapping.kind == "trades":
        trades, skipped = _trades_mapped(mapping, recs)
        return {"format": "generic", "headers": headers, "needs_mapping": False, "guess": None, "trades": trades,
                "open_positions": [], "skipped": skipped}
    fills, skipped = _fills_mapped(mapping, recs)
    trades, open_left = pair_fills(fills, "CSV")
    return {"format": "generic", "headers": headers, "needs_mapping": False, "guess": None, "trades": trades,
            "open_positions": open_left, "skipped": skipped}
