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

Seed: see memory/test_credentials.md (user A trades ABCD 2026-11-03 −252 flagged, ABCD 2026-11-20 +998 realized override 995, TSLA short 2026-10-15 +99).
