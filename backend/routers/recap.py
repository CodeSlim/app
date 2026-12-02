"""Daily recap email (weekdays 8 PM Eastern via platform cron) sent through the app's Gmail connection.

Recaps the journal owner's trades for the Eastern-time day; skipped when no trades were logged."""

import base64
import hmac
import html
import logging
import os
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from pymongo.errors import DuplicateKeyError

from clerk_auth import require_user
from lib.clerk_users import user_email, user_id_for_email
from lib.connectors import ConnectorError, call_provider
from lib.dates import today_iso
from lib.db import db
from models.trade import RecapPreview, RecapSettingsUpdate, RecapStatus
from routers import sheet_sync

router = APIRouter()
log = logging.getLogger("recap")

TZ = "America/New_York"
KEY = "daily_recap"
GMAIL_SEND = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"


def _conn() -> str:
    return os.environ.get("GMAIL_CONNECTION_ID", "")


async def _settings() -> dict:
    doc = await db.app_settings.find_one({"key": KEY}, {"_id": 0}) or {}
    doc.setdefault("enabled", True)
    if not doc.get("to_email"):
        doc["to_email"] = os.environ.get("RECAP_TO_EMAIL", "").strip().lower()
    return doc


async def _save(**fields) -> None:
    await db.app_settings.update_one({"key": KEY}, {"$set": {"key": KEY, **fields}}, upsert=True)


async def _owner_email() -> str:
    return (await sheet_sync._settings()).get("owner_email", "")


def _money(n: float) -> str:
    return f"{'+' if n > 0 else '−' if n < 0 else ''}${abs(n):,.2f}"


def _color(n: float) -> str:
    return "#047857" if n > 0 else "#B91C1C" if n < 0 else "#475569"


async def build_recap(user_id: str, day: str) -> RecapPreview | None:
    from routers.trades import _filtered  # lazy: avoid import cycle

    empty = {"ticker": None, "setup": None, "tag": None}
    trades = await _filtered(user_id, {**empty, "date_from": day, "date_to": day, "status": "closed"})
    if not trades:
        return None
    d = datetime.strptime(day, "%Y-%m-%d")
    week = await _filtered(user_id, {**empty, "date_from": (d - timedelta(days=d.weekday())).strftime("%Y-%m-%d"), "date_to": day, "status": "closed"})
    month = await _filtered(user_id, {**empty, "date_from": day[:8] + "01", "date_to": day, "status": "closed"})
    opens = await _filtered(user_id, {**empty, "date_from": None, "date_to": None, "status": "open"})
    unreal = sum(t.unrealized_pl or 0 for t in opens)
    nets = [t.net_pl for t in trades]
    net, wins = sum(nets), sum(1 for n in nets if n > 0)
    win_rate = wins / len(trades) * 100
    wk, mo = sum(t.net_pl for t in week), sum(t.net_pl for t in month)
    best = max(trades, key=lambda t: t.net_pl)
    worst = min(trades, key=lambda t: t.net_pl)
    nice_day = d.strftime("%A, %B %-d, %Y")
    subject = f"Trading recap {d.strftime('%a %b %-d')}: {_money(net)} · {len(trades)} trade{'s' if len(trades) != 1 else ''} · {win_rate:.0f}% wins"

    short_badge = ' <span style="color:#64748B;font-weight:400">short</span>'
    cell = "padding:6px 8px;border-bottom:1px solid #E2E8F0"
    rows = "".join(
        f"<tr><td style='{cell};font-weight:600'>{html.escape(t.ticker)}{short_badge if t.side == 'short' else ''}</td>"
        f"<td style='{cell};text-align:right'>${t.entry_price:,.4g}</td>"
        f"<td style='{cell};text-align:right'>${t.exit_price:,.4g}</td>"
        f"<td style='{cell};text-align:right'>{t.shares:,.0f}</td>"
        f"<td style='{cell};text-align:right;color:{_color(t.net_pl)};font-weight:600'>{_money(t.net_pl)}</td>"
        f"<td style='{cell};color:#475569'>{html.escape(t.setup_type or '—')}</td>"
        f"<td style='{cell};color:#475569;font-size:12px'>{html.escape(t.notes[:140])}</td></tr>"
        for t in sorted(trades, key=lambda t: t.net_pl, reverse=True)
    )

    def tile(label: str, value: str, color: str = "#0F172A") -> str:
        return (f"<td style='padding:12px;background:#F1F5F9;border-radius:8px'>"
                f"<div style='font-size:11px;letter-spacing:1px;text-transform:uppercase;color:#64748B'>{label}</div>"
                f"<div style='font-size:20px;font-weight:700;color:{color};margin-top:4px'>{value}</div></td>")

    body = f"""<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#0F172A;max-width:720px">
<p style="font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#0284C7;margin:0">Projection Pro · Daily recap</p>
<h2 style="margin:4px 0 16px">{nice_day}</h2>
<table cellspacing="8" style="width:100%;border-collapse:separate"><tr>
{tile("Net P/L", _money(net), _color(net))}{tile("Trades", str(len(trades)))}{tile("Win rate", f"{win_rate:.0f}%")}
</tr><tr>
{tile("Week to date", _money(wk), _color(wk))}{tile("Month to date", _money(mo), _color(mo))}{tile("Fees", f"${sum(t.fees for t in trades):,.2f}")}
</tr><tr>
{tile(f"Open positions", str(len(opens)))}{tile("Unrealized P/L", _money(unreal), _color(unreal))}<td></td>
</tr></table>
<p style="margin:16px 0 6px;color:#475569">Best: <b>{html.escape(best.ticker)}</b> {_money(best.net_pl)} · Worst: <b>{html.escape(worst.ticker)}</b> {_money(worst.net_pl)}</p>
<table style="width:100%;border-collapse:collapse;font-size:13px">
<tr style="text-align:left;color:#64748B;font-size:11px;text-transform:uppercase">
<th style="padding:6px 8px">Ticker</th><th style="padding:6px 8px;text-align:right">Entry</th><th style="padding:6px 8px;text-align:right">Exit</th>
<th style="padding:6px 8px;text-align:right">Shares</th><th style="padding:6px 8px;text-align:right">Net P/L</th><th style="padding:6px 8px">Setup</th><th style="padding:6px 8px">Notes</th></tr>
{rows}</table>
<p style="color:#94A3B8;font-size:11px;margin-top:20px">Sent by Projection Pro on weekdays at 8 PM Eastern. Days with no trades are skipped.</p></div>"""
    return RecapPreview(date=day, subject=subject, html=body, trades=len(trades))


async def _send(to: str, recap: RecapPreview) -> None:
    msg = EmailMessage()
    msg["To"] = to
    msg["Subject"] = recap.subject
    msg.set_content(f"{recap.subject}\n\nOpen this email in an HTML-capable client to see the full recap.")
    msg.add_alternative(recap.html, subtype="html")
    raw = base64.urlsafe_b64encode(msg.as_bytes()).decode().rstrip("=")
    r = await call_provider(_conn(), "POST", GMAIL_SEND, json={"raw": raw})
    if r.status_code >= 300:
        raise RuntimeError(f"Gmail refused the message ({r.status_code}).")


async def run_recap(day: str, source: str) -> str:
    """Build and send the owner's recap for `day`. Returns a short result string (also stored)."""
    s = await _settings()
    owner = await _owner_email()
    result: str
    try:
        if not _conn():
            result = "Gmail is not connected"
        elif not s.get("to_email"):
            result = "No recipient set"
        elif not owner or not (uid := await user_id_for_email(owner)):
            result = f"No ledger account found for {owner or 'the journal owner'}"
        elif not (recap := await build_recap(uid, day)):
            result = f"Skipped {day}: no trades logged"
        else:
            await _send(s["to_email"], recap)
            await _save(last_sent_at=datetime.now(timezone.utc), last_sent_date=day)
            result = f"Sent recap for {day} ({recap.trades} trades) to {s['to_email']}"
    except ConnectorError as e:
        result = "Gmail connection expired — reconnect Gmail in the Emergent chat" if e.code == "connection_expired" else f"Gmail unavailable ({e.code})"
    except Exception as e:  # noqa: BLE001
        result = f"Failed: {str(e)[:200]}"
    log.info("recap (%s): %s", source, result)
    await _save(last_result=result, last_run_at=datetime.now(timezone.utc))
    return result


async def _cron_job(day: str) -> None:
    s = await _settings()
    if not s.get("enabled"):
        await _save(last_result=f"Skipped {day}: recap turned off")
        return
    if s.get("last_sent_date") == day:
        return
    await run_recap(day, "cron")


@router.post("/cron/daily-recap")
async def cron_daily_recap(request: Request, background: BackgroundTasks):
    # Cron endpoints must ack 2xx immediately; enqueue/background the actual work.
    secret = os.environ.get("WEBHOOK_CRON_SECRET", "")
    auth = request.headers.get("authorization", "")
    token = auth[7:] if auth.lower().startswith("bearer ") else ""
    if not secret or not token or not hmac.compare_digest(token, secret):
        raise HTTPException(status_code=401, detail="Unauthorized")
    try:
        envelope = await request.json()
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid body")
    if not isinstance(envelope, dict):
        raise HTTPException(status_code=400, detail="Invalid body")
    run_id = request.headers.get("x-webhook-id") or envelope.get("run_id") or ""
    if run_id:
        try:
            await db.cron_runs.insert_one({"run_id": run_id, "name": "daily-recap", "at": datetime.now(timezone.utc)})
        except DuplicateKeyError:
            return {"status": "duplicate"}
    background.add_task(_cron_job, today_iso(TZ))
    return {"status": "accepted"}


# ---------- owner controls ----------
async def _is_owner(user: dict) -> bool:
    owner = await _owner_email()
    return bool(owner) and (await user_email(user["user_id"])) == owner


async def _require_owner(user: dict) -> None:
    if not await _is_owner(user):
        raise HTTPException(status_code=403, detail="Only the journal owner can manage the recap email")


async def _status(user: dict) -> RecapStatus:
    if not await _is_owner(user):
        return RecapStatus(is_owner=False, available=bool(_conn()))
    s = await _settings()
    last = s.get("last_sent_at")
    if isinstance(last, datetime) and last.tzinfo is None:
        last = last.replace(tzinfo=timezone.utc)
    return RecapStatus(is_owner=True, available=bool(_conn()), enabled=bool(s.get("enabled")), to_email=s.get("to_email") or None,
                       last_sent_at=last, last_result=s.get("last_result"))


@router.get("/recap", response_model=RecapStatus)
async def recap_status(user: dict = Depends(require_user)):
    return await _status(user)


@router.put("/recap", response_model=RecapStatus)
async def recap_update(body: RecapSettingsUpdate, user: dict = Depends(require_user)):
    await _require_owner(user)
    fields: dict = {}
    if body.enabled is not None:
        fields["enabled"] = body.enabled
    if body.to_email is not None:
        em = body.to_email.strip().lower()
        if "@" not in em:
            raise HTTPException(status_code=422, detail="Enter a valid email")
        fields["to_email"] = em
    if fields:
        await _save(**fields)
    return await _status(user)


@router.get("/recap/preview", response_model=RecapPreview)
async def recap_preview(date: str | None = None, user: dict = Depends(require_user)):
    day = date or today_iso(TZ)
    recap = await build_recap(user["user_id"], day)
    if not recap:
        raise HTTPException(status_code=404, detail=f"No trades logged on {day}")
    return recap


@router.post("/recap/send-now", response_model=RecapStatus)
async def recap_send_now(date: str | None = None, user: dict = Depends(require_user)):
    await _require_owner(user)
    day = date or today_iso(TZ)
    result = await run_recap(day, "manual")
    if result.startswith("Skipped"):
        raise HTTPException(status_code=404, detail=f"No trades logged on {day}")
    return await _status(user)
