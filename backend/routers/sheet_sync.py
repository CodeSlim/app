"""Copy the owner's ledger to a Google Sheet ("Projection Pro Trade Journal") via the app's Google Sheets connection.

Only the ledger account whose email matches the owner email syncs. The whole Trades tab is rewritten
after every change, so edits and deletes stay in step with the app."""

import logging
import os
from datetime import datetime, timezone
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException

from clerk_auth import require_user
from lib.clerk_users import user_email
from lib.connectors import ConnectorError, call_provider
from lib.db import db
from models.trade import SheetOwnerUpdate, SheetSyncStatus

router = APIRouter()
log = logging.getLogger("sheet_sync")

SHEETS = "https://sheets.googleapis.com/v4/spreadsheets"
TAB = "Trades"
KEY = "sheet_sync"


def _conn() -> str:
    return os.environ.get("GOOGLESHEETS_CONNECTION_ID", "")


async def _settings() -> dict:
    doc = await db.app_settings.find_one({"key": KEY}, {"_id": 0}) or {}
    if not doc.get("owner_email"):
        doc["owner_email"] = os.environ.get("SHEET_SYNC_OWNER_EMAIL", "").strip().lower()
    return doc


async def _save(**fields) -> None:
    await db.app_settings.update_one({"key": KEY}, {"$set": {"key": KEY, **fields}}, upsert=True)


async def _is_owner(user_id: str, settings: dict) -> bool:
    owner = settings.get("owner_email", "")
    if not owner:  # nobody linked yet: the first account to turn sync on becomes the owner
        return True
    return (await user_email(user_id)) == owner


def _friendly(e: Exception) -> str:
    if isinstance(e, ConnectorError):
        if e.code == "connection_expired":
            return "Google Sheets connection expired — reconnect Google Sheets in the Emergent chat."
        if e.code == "connection_not_found":
            return "Google Sheets is not connected — connect it in the Emergent chat."
        return f"Google Sheets is unavailable right now ({e.code}). Try again shortly."
    return str(e)[:300]


async def _create_sheet() -> tuple[str, str]:
    r = await call_provider(_conn(), "POST", SHEETS, json={
        "properties": {"title": "Projection Pro Trade Journal"},
        "sheets": [
            {"properties": {"title": TAB, "gridProperties": {"frozenRowCount": 1}}},
            {"properties": {"title": "Monthly Summary", "gridProperties": {"frozenRowCount": 1}}},
        ],
    })
    if r.status_code >= 300:
        raise RuntimeError(f"Could not create the Google Sheet ({r.status_code}).")
    body = r.json()
    return body["spreadsheetId"], body["spreadsheetUrl"]


SUMMARY_TAB = "Monthly Summary"
SUMMARY_COLS = ["Month", "Trades", "Wins", "Losses", "Win Rate %", "Gross P/L", "Fees", "Net P/L", "Best Setup",
                "Best Setup Net P/L", "Largest Gain", "Largest Loss"]


def monthly_summary(trades: list) -> list[list]:
    """One row per month (newest first) + a total row."""
    by_month: dict[str, list] = {}
    trades = [t for t in trades if t.status == "closed"]  # realized only
    for t in trades:
        by_month.setdefault(t.trade_date[:7], []).append(t)

    def row(label: str, ts: list) -> list:
        nets = [t.net_pl for t in ts]
        wins, losses = sum(1 for n in nets if n > 0), sum(1 for n in nets if n < 0)
        setups: dict[str, float] = {}
        for t in ts:
            if t.setup_type:
                setups[t.setup_type] = setups.get(t.setup_type, 0) + t.net_pl
        best = max(setups.items(), key=lambda kv: kv[1]) if setups else ("", 0)
        return [label, len(ts), wins, losses, round(wins / len(ts) * 100, 1) if ts else 0,
                round(sum(t.gross_pl for t in ts), 2), round(sum(t.fees for t in ts), 2), round(sum(nets), 2),
                best[0], round(best[1], 2) if best[0] else "", round(max(nets), 2) if nets and max(nets) > 0 else "",
                round(min(nets), 2) if nets and min(nets) < 0 else ""]

    rows = [row(m, by_month[m]) for m in sorted(by_month, reverse=True)]
    return [SUMMARY_COLS] + rows + ([[]] + [row("All time", trades)] if trades else [])


async def _write_tab(spreadsheet_id: str, tab: str, values: list[list]) -> None:
    rng = quote(f"'{tab}'!A:Z", safe="")
    r = await call_provider(_conn(), "POST", f"{SHEETS}/{spreadsheet_id}/values/{rng}:clear")
    if r.status_code == 404:
        raise RuntimeError("The journal sheet was deleted or moved — click 'Create new sheet'.")
    if r.status_code == 400:  # tab missing (renamed/removed or older sheet): add it
        await call_provider(_conn(), "POST", f"{SHEETS}/{spreadsheet_id}:batchUpdate", json={
            "requests": [{"addSheet": {"properties": {"title": tab, "gridProperties": {"frozenRowCount": 1}}}}]})
    elif r.status_code == 403:
        raise RuntimeError("The connected Google account can't edit the journal sheet.")
    elif r.status_code >= 300:
        raise RuntimeError(f"Google Sheets error ({r.status_code}).")
    a1 = quote(f"'{tab}'!A1", safe="")
    r = await call_provider(_conn(), "PUT", f"{SHEETS}/{spreadsheet_id}/values/{a1}",
                            params={"valueInputOption": "USER_ENTERED"}, json={"values": values})
    if r.status_code >= 300:
        raise RuntimeError(f"Google Sheets error while writing {tab} ({r.status_code}).")


async def _write_all(spreadsheet_id: str, user_id: str) -> int:
    from routers.trades import EXPORT_COLS, _filtered, _row  # lazy: trades imports this module

    trades = await _filtered(user_id, {"ticker": None, "setup": None, "tag": None, "date_from": None, "date_to": None})
    await _write_tab(spreadsheet_id, TAB, [[c for c, _ in EXPORT_COLS]] + [_row(t) for t in trades])
    await _write_tab(spreadsheet_id, SUMMARY_TAB, monthly_summary(trades))
    return len(trades)


async def resync(user_id: str) -> None:
    s = await _settings()
    try:
        n = await _write_all(s["spreadsheet_id"], user_id)
        await _save(last_synced_at=datetime.now(timezone.utc), last_error=None, synced_rows=n)
    except Exception as e:  # noqa: BLE001 — surfaced to the owner in the app
        log.warning("sheet sync failed: %s", e)
        await _save(last_error=_friendly(e))


async def after_change(user_id: str) -> None:
    """Background task after any ledger change."""
    s = await _settings()
    if not (_conn() and s.get("enabled") and s.get("spreadsheet_id")):
        return
    if s.get("owner_email") and (await user_email(user_id)) != s["owner_email"]:
        return
    await resync(user_id)


async def _status(user_id: str) -> SheetSyncStatus:
    s = await _settings()
    owner = await _is_owner(user_id, s)
    last = s.get("last_synced_at")
    if isinstance(last, datetime) and last.tzinfo is None:
        last = last.replace(tzinfo=timezone.utc)
    if not owner:
        return SheetSyncStatus(available=bool(_conn()), is_owner=False)
    return SheetSyncStatus(
        available=bool(_conn()), is_owner=True, owner_email=s.get("owner_email") or None,
        enabled=bool(s.get("enabled")), spreadsheet_url=s.get("spreadsheet_url"),
        last_synced_at=last, last_error=s.get("last_error"), synced_rows=s.get("synced_rows", 0),
    )


async def _require_owner(user: dict) -> dict:
    s = await _settings()
    if not await _is_owner(user["user_id"], s):
        raise HTTPException(status_code=403, detail="Only the journal owner can change sheet sync")
    if not _conn():
        raise HTTPException(status_code=503, detail="Google Sheets is not connected")
    return s


@router.get("/sheet-sync", response_model=SheetSyncStatus)
async def get_status(user: dict = Depends(require_user)):
    return await _status(user["user_id"])


@router.post("/sheet-sync/enable", response_model=SheetSyncStatus)
async def enable(recreate: bool = False, user: dict = Depends(require_user)):
    s = await _require_owner(user)
    if not s.get("owner_email"):
        await _save(owner_email=await user_email(user["user_id"]))
    if recreate or not s.get("spreadsheet_id"):
        try:
            sid, url = await _create_sheet()
        except Exception as e:  # noqa: BLE001
            raise HTTPException(status_code=502, detail=_friendly(e))
        await _save(spreadsheet_id=sid, spreadsheet_url=url)
    await _save(enabled=True)
    await resync(user["user_id"])
    return await _status(user["user_id"])


@router.post("/sheet-sync/disable", response_model=SheetSyncStatus)
async def disable(user: dict = Depends(require_user)):
    await _require_owner(user)
    await _save(enabled=False)
    return await _status(user["user_id"])


@router.post("/sheet-sync/sync-now", response_model=SheetSyncStatus)
async def sync_now(user: dict = Depends(require_user)):
    s = await _require_owner(user)
    if not s.get("spreadsheet_id"):
        raise HTTPException(status_code=400, detail="Turn on sheet sync first")
    await resync(user["user_id"])
    return await _status(user["user_id"])


@router.put("/sheet-sync/owner", response_model=SheetSyncStatus)
async def change_owner(body: SheetOwnerUpdate, user: dict = Depends(require_user)):
    await _require_owner(user)
    email = body.email.strip().lower()
    if "@" not in email:
        raise HTTPException(status_code=422, detail="Enter a valid email")
    # A new owner gets a fresh sheet the first time they turn sync on, so ledgers never mix.
    same = email == (await user_email(user["user_id"]))
    update = {"owner_email": email}
    if not same:
        update.update(enabled=False, spreadsheet_id=None, spreadsheet_url=None, last_synced_at=None,
                      last_error=None, synced_rows=0)
    await _save(**update)
    return await _status(user["user_id"])
