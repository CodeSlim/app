# Projection Pro — Stock Trade Calculator + Trade Ledger

## Calculator (`/`, public, no login, works offline)
All math in `frontend/src/lib/calc.ts`.
- Trade Inputs: entry, sell/target, stop loss, shares, commission (flat $ per side or % of value per side) + presets.
- Projection: Total Cost = entry*shares + buyFee; Total (Sell) = target*shares − sellFee; P/L = sale − cost;
  Percent Gain/Loss = P/L / cost; Price move % = (target−entry)/entry; total fees; break-even.
  "Log to ledger" button (testid `log-to-ledger-button`) stores a prefill in sessionStorage (`ledger-prefill`) and navigates to /ledger, which opens the Log Trade dialog prefilled (entry, exit=target, shares, total fees).
- Risk: risk/share = entry − stop; Total Risk = loss at stop incl. fees; Risk %; R:R = (target−entry)/(entry−stop).
- Ladder: ¢/$ moves and % moves tabs, rows incl. Entry/Target/Stop highlighted.
- Share Sizing: shares = floor(capital/price), remaining = capital − shares*price; "Apply" sets shares+entry.
- Theme: Auto (light 06–18 local, dark otherwise) / Light / Dark, persisted in localStorage `theme-mode`.
- Desktop install (PWA): manifest + `public/sw.js` (network-first, skips /api). Header is a window drag region (`app-region: drag`).

Defaults: entry 1.03, target 1.25, stop 0.98, shares 5000, fee 0 → P/L +$1,100.00, +21.36%, R:R 4.40 : 1. Sizer: $240 @ $1.03 → 233 shares, $0.01.

## Auth
Emergent-managed Clerk (email+password, Google). `backend/clerk_auth.py` (`require_user`), `frontend/src/components/auth/ClerkAuthProvider.tsx`
(caches /api/clerk/config in localStorage so the app still opens offline; registers getToken with `lib/api.ts` → Bearer header).
Routes: `/sign-in/*`, `/sign-up/*`; after sign-in → `/ledger`. `/ledger` redirects signed-out users to `/sign-in`. No roles.

## Trade Ledger (`/ledger`, signed-in, data per user_id)
Collection `trades` (backend/models/trade.py ↔ frontend/src/lib/ledger.ts). Fields: trade_date (YYYY-MM-DD), ticker (uppercased),
side long|short, entry_price, exit_price, shares, fees, realized_override (null→auto), wash_sale_adjustment (≥0, disallowed loss),
setup_type (defaults list + custom), tags[], notes. Computed & stored: gross_pl = (exit−entry)*shares*(±1), net_pl = gross − fees,
return_pct, realized_gain_loss (override or net), adjusted_realized = realized + wash adj.
Wash sale flag (computed per request): losing trade with another same-ticker trade within ±30 days → flag, suggested = −net_pl; user applies it in edit dialog.

API (all require Bearer): GET /api/trades, GET /api/trades/stats, GET /api/trades/export?format=csv|xlsx — all accept filters
ticker, setup, tag, date_from, date_to; GET /api/trades/meta; POST /api/trades; PUT/DELETE /api/trades/{id} (404 if not owner).
Stats: total trades, wins/losses, win rate, avg winner/loser, largest gain/loss, gross/fees/net totals, realized, wash adj, adjusted realized,
profit factor, week (Mon–Sun) & month P/L of server today, monthly/weekly buckets, equity curve. UI: stats grid, chart (Equity/Monthly/Weekly), filters bar, trade table (click row to edit), delete confirm dialog, CSV/Excel export.

Seed: see memory/test_credentials.md

## Chart screenshots (one per trade)
PUT/GET/DELETE /api/trades/{id}/screenshot (multipart `file`, png/jpeg/webp/gif ≤ 8 MB). Stored in `trade_images` {trade_id,user_id,content_type,data}; trade.has_screenshot flag.
UI: ScreenshotField in the trade dialog (click / drag / paste Ctrl+V, saved with the trade; lightbox); camera icon in table rows.

## Setup Performance
LedgerStats.by_setup / by_tag: [{name, trades, wins, losses, win_rate, net_pl, avg_pl}] (respect filters). UI PerformancePanel (By setup / By tag tabs).

## Broker CSV import
`lib/broker_import.py`: auto-detects Webull (Orders: Symbol,Side,Status,Filled,Avg Price,Filled Time), Schwab (Date,Action,Symbol,Quantity,Price,Fees & Comm),
thinkorswim (Account Trade History section: Exec Time,Side,Qty,Symbol,Price; STOCK only); otherwise column mapping (kind fills|trades, remembered in localStorage per header set).
Executions are paired per ticker flat→flat (avg entry/exit, long or short); still-open positions reported, not imported.
POST /api/trades/import/preview (multipart file + optional `mapping` JSON) → preview with duplicate flags; POST /api/trades/import/commit {trades} → {inserted, duplicates_skipped}.
Imported trades get tag "Imported" and note "Imported from <broker> CSV". Then Export → Excel gives the .xlsx.

## Google Sheets journal sync
Connection: GOOGLESHEETS_CONNECTION_ID in backend/.env (owner's Google account via Emergent connector; tokens via lib/connectors.py).
Owner = ledger login whose email == app_settings{key:"sheet_sync"}.owner_email (default env SHEET_SYNC_OWNER_EMAIL = dcslim2012@gmail.com). Only the owner sees the SheetSyncCard.
Endpoints: GET /api/sheet-sync, POST /enable[?recreate=true] (creates "Projection Pro Trade Journal" with tab "Trades"), /disable, /sync-now, PUT /owner {email}.
After any trade create/update/delete/import (owner only, when enabled) the whole Trades tab is rewritten in a background task. Test accounts are NOT the owner — do not enable sync in tests (writes to the user's real Google Drive).

## Calculator defaults
All calculator + share-sizer inputs start empty (placeholder 0.00 / 0) with "Clear" buttons; presets still fill examples. Money formatters never show "-$0.00".

## Google Sheet "Monthly Summary" tab
Written on every sync with the Trades tab: Month, Trades, Wins, Losses, Win Rate %, Gross, Fees, Net, Best Setup (+net), Largest Gain/Loss, plus an All-time row. Tab auto-created for older sheets.

## Trade Review Mode
Ledger "Review" button → full-screen portal (ReviewMode.tsx) over the currently filtered trades, oldest→newest; ←/→ (or j/k), E = edit, Esc = close; chart screenshot + stats + notes. Quick range chips in the filter bar: Today / This week / Last week / This month (server today, APP_TZ=America/New_York).

## Trading Days calendar
LedgerStats.daily [{period: YYYY-MM-DD, net_pl, trades}]. CalendarHeatmap: Mon-first month grid, green/red intensity by size, weekly totals column, month summary (green/red days, best/worst); click a day → filters to that day.

## Daily recap email (Gmail connector)
GMAIL_CONNECTION_ID, RECAP_TO_EMAIL (default dcslim2012@gmail.com), WEBHOOK_CRON_SECRET in backend/.env. `.emergent/crons.yml` daily-recap: "0 20 * * 1-5" America/New_York → POST /api/cron/daily-recap (Bearer secret, idempotent via cron_runs.run_id, background task).
Recaps the journal owner's (sheet_sync owner_email) trades for the ET day; skipped when none. app_settings{key:"daily_recap"}: enabled, to_email, last_sent_at, last_sent_date, last_result.
Owner endpoints: GET/PUT /api/recap, GET /api/recap/preview?date=, POST /api/recap/send-now?date= (sends a real email — never call in tests). RecapCard (owner only): on/off switch, preview (iframe), send now, change recipient.

## Open positions (realized vs unrealized)
Trade.status "open"|"closed" (missing → closed). Open: exit_price null, current_price (manual mark), opened_date; computed unrealized_pl = (current−entry)*shares*(±1) (fees excluded), unrealized_pct, market_value; gross/net/realized = 0.
ALL realized stats (totals, win rate, avg/largest, week/month, charts, calendar, setup/tag performance, sheet Monthly Summary, recap) use CLOSED trades only.
Stats extra: open_positions, open_priced, open_cost_basis, open_market_value, total_unrealized_pl (open positions ignore date filters).
Endpoints: GET /api/trades?status=open|closed; PATCH /api/trades/{id}/price {current_price}; POST /api/trades/{id}/close {shares, exit_price, close_date, fees} → {closed, remaining}.
Partial close → new CLOSED record (proportional entry fees + closing fees, opened_date kept), open record keeps the rest; full close converts the open record itself. 400 if already closed, 422 if shares > open.
Calculator "Log to ledger" prefills an OPEN position (current = entry). CSV import: unsold shares become OPEN positions (partly-sold part imported as closed).
UI: OpenPositions panel (inline current price, Close dialog with 25%/50%/All), stats row Open Positions / Unrealized P/L / Open Market Value; "Realized Net P/L" label; trade dialog Open/Closed toggle.
