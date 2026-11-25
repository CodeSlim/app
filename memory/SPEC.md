# Projection Pro — Stock Trade Calculator

Live, client-side calculator only (no saving, no auth, no backend endpoints used beyond template `/api/`).
All math in `frontend/src/lib/calc.ts`; single page `/` (`frontend/src/pages/Home.tsx`).

## Sections
- Trade Inputs: entry, sell/target, stop loss, shares, commission (flat $ per side or % of value per side) + presets.
- Projection: Total Cost = entry*shares + buyFee; Total (Sell) = target*shares − sellFee; P/L = sale − cost;
  Percent Gain/Loss = P/L / cost; Price move % = (target−entry)/entry; total fees; break-even.
- Risk: risk/share = entry − stop; Total Risk = loss at stop incl. fees; Risk %; R:R = (target−entry)/(entry−stop).
- Ladder: ¢/$ moves and % moves tabs, rows incl. Entry/Target/Stop highlighted; Price Δ%, Total, P/L, Return %.
- Share Sizing: shares = floor(capital/price), remaining = capital − shares*price; "Apply" sets shares+entry.
- Theme: Auto (light 06–18 local, dark otherwise) / Light / Dark, persisted in localStorage `theme-mode`.

- Desktop install (PWA): `public/manifest.webmanifest`, `public/sw.js` (network-first, offline cache fallback, skips /api),
  icons `public/pwa-*.png`; SW registered in `main.tsx` via `lib/pwa.ts`. Header "Install app" button (testid
  `install-app-button`) triggers the native prompt, or shows manual-install instructions toast when unavailable; hidden when running installed.

Defaults: entry 1.03, target 1.25, stop 0.98, shares 5000, fee 0 → P/L +$1,100.00, +21.36%, risk/share $0.05, total risk $250, R:R 4.40 : 1.
Sizer default: $240 @ $1.03 → 233 shares, $0.01 remaining.
