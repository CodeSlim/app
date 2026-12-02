// Hand-written mirrors of backend/models/trade.py — keep in sync.
export type Side = "long" | "short";
export type TradeStatus = "open" | "closed";

export interface TradeIn {
  trade_date: string;
  ticker: string;
  side: Side;
  status: TradeStatus;
  entry_price: number;
  exit_price: number | null;
  current_price: number | null;
  opened_date: string | null;
  shares: number;
  fees: number;
  realized_override: number | null;
  wash_sale_adjustment: number;
  setup_type: string;
  tags: string[];
  notes: string;
}

export interface Trade extends TradeIn {
  id: string;
  gross_pl: number;
  net_pl: number;
  return_pct: number;
  realized_gain_loss: number;
  adjusted_realized: number;
  unrealized_pl: number | null;
  unrealized_pct: number | null;
  market_value: number | null;
  created_at: string;
  has_screenshot: boolean;
  wash_sale_flag: boolean;
  wash_sale_suggested: number;
  wash_sale_related: string[];
}

export interface Bucket {
  period: string;
  net_pl: number;
  trades: number;
}

export interface EquityPoint {
  date: string;
  net_pl: number;
  cumulative: number;
}

export interface LedgerStats {
  total_trades: number;
  wins: number;
  losses: number;
  win_rate: number;
  avg_winner: number;
  avg_loser: number;
  largest_gain: number;
  largest_loss: number;
  total_gross_pl: number;
  total_fees: number;
  total_net_pl: number;
  total_realized: number;
  total_wash_adjustment: number;
  total_adjusted_realized: number;
  profit_factor: number | null;
  week_net_pl: number;
  month_net_pl: number;
  today: string;
  monthly: Bucket[];
  weekly: Bucket[];
  daily: Bucket[];
  equity: EquityPoint[];
  wash_sale_flags: number;
  by_setup: GroupPerf[];
  by_tag: GroupPerf[];
  open_positions: number;
  open_priced: number;
  open_cost_basis: number;
  open_market_value: number;
  total_unrealized_pl: number;
}

export interface CloseRequest {
  shares: number;
  exit_price: number;
  close_date: string;
  fees: number;
}

export interface CloseResult {
  closed: Trade;
  remaining: Trade | null;
}

export interface GroupPerf {
  name: string;
  trades: number;
  wins: number;
  losses: number;
  win_rate: number;
  net_pl: number;
  avg_pl: number;
}

export interface ImportMapping {
  kind: "fills" | "trades";
  date: string;
  symbol: string;
  side?: string | null;
  qty?: string | null;
  price?: string | null;
  entry?: string | null;
  exit?: string | null;
  shares?: string | null;
  fees?: string | null;
}

export interface ImportPreviewTrade extends TradeIn {
  duplicate: boolean;
}

export interface ImportPreview {
  format: "webull" | "schwab" | "thinkorswim" | "generic";
  headers: string[];
  needs_mapping: boolean;
  guess: ImportMapping | null;
  trades: ImportPreviewTrade[];
  open_positions: string[];
  skipped: number;
}

export interface ImportResult {
  inserted: number;
  duplicates_skipped: number;
}

export interface RecapStatus {
  is_owner: boolean;
  available: boolean;
  enabled: boolean;
  to_email: string | null;
  schedule: string;
  last_sent_at: string | null;
  last_result: string | null;
}

export interface RecapPreview {
  date: string;
  subject: string;
  html: string;
  trades: number;
}

export interface SheetSyncStatus {
  available: boolean;
  is_owner: boolean;
  owner_email: string | null;
  enabled: boolean;
  spreadsheet_url: string | null;
  last_synced_at: string | null;
  last_error: string | null;
  synced_rows: number;
}

export interface LedgerMeta {
  setup_types: string[];
  tags: string[];
  tickers: string[];
}

export interface LedgerFilters {
  ticker: string;
  setup: string;
  tag: string;
  date_from: string;
  date_to: string;
}

export const EMPTY_FILTERS: LedgerFilters = { ticker: "", setup: "", tag: "", date_from: "", date_to: "" };

export function filterQuery(f: LedgerFilters, extra: Record<string, string> = {}): string {
  const p = new URLSearchParams();
  Object.entries({ ...f, ticker: f.ticker.trim(), ...extra }).forEach(([k, v]) => v && p.set(k, v));
  const s = p.toString();
  return s ? `?${s}` : "";
}

// ----- prefill from the calculator -----
export interface TradeDraft {
  entry_price: string;
  exit_price: string;
  shares: string;
  fees: string;
  status?: TradeStatus;
}

const PREFILL_KEY = "ledger-prefill";

export function savePrefill(d: TradeDraft) {
  try {
    sessionStorage.setItem(PREFILL_KEY, JSON.stringify(d));
  } catch {
    /* ignore */
  }
}

export function readPrefill(): TradeDraft | null {
  try {
    const raw = sessionStorage.getItem(PREFILL_KEY);
    return raw ? (JSON.parse(raw) as TradeDraft) : null;
  } catch {
    return null;
  }
}

export function clearPrefill() {
  try {
    sessionStorage.removeItem(PREFILL_KEY);
  } catch {
    /* ignore */
  }
}
