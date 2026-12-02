export type FeeMode = "flat" | "percent";

export interface TradeInputs {
  entry: number;
  target: number;
  stop: number;
  shares: number;
  fee: number; // $ per trade side (flat) or % of trade value per side
  feeMode: FeeMode;
}

export const num = (s: string): number => {
  const n = parseFloat(s.replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
};

export function sideFee(t: TradeInputs, price: number): number {
  if (t.fee <= 0) return 0;
  return t.feeMode === "flat" ? t.fee : (price * t.shares * t.fee) / 100;
}

export interface Outcome {
  price: number;
  priceChangePct: number; // gross % move from entry
  sale: number; // net of sell fee
  pl: number; // net of both fees
  returnPct: number; // pl / total cost
}

export function totalCost(t: TradeInputs): number {
  return t.entry * t.shares + sideFee(t, t.entry);
}

export function outcomeAt(t: TradeInputs, price: number): Outcome {
  const cost = totalCost(t);
  const sale = price * t.shares - sideFee(t, price);
  const pl = sale - cost;
  return {
    price,
    priceChangePct: t.entry > 0 ? ((price - t.entry) / t.entry) * 100 : 0,
    sale,
    pl,
    returnPct: cost > 0 ? (pl / cost) * 100 : 0,
  };
}

export function breakEven(t: TradeInputs): number {
  if (t.shares <= 0) return 0;
  const cost = totalCost(t);
  if (t.feeMode === "flat") return (cost + Math.max(t.fee, 0)) / t.shares;
  const p = Math.max(t.fee, 0) / 100;
  return p >= 1 ? 0 : cost / (t.shares * (1 - p));
}

export interface Risk {
  riskPerShare: number;
  totalRisk: number; // net loss at stop incl. fees
  riskPct: number; // of total cost
  rewardPerShare: number;
  totalReward: number;
  rr: number | null; // reward-to-risk (per share)
}

export function risk(t: TradeInputs): Risk {
  const riskPerShare = t.entry - t.stop;
  const atStop = outcomeAt(t, t.stop);
  const totalRisk = -atStop.pl;
  const cost = totalCost(t);
  const rewardPerShare = t.target - t.entry;
  return {
    riskPerShare,
    totalRisk,
    riskPct: cost > 0 ? (totalRisk / cost) * 100 : 0,
    rewardPerShare,
    totalReward: outcomeAt(t, t.target).pl,
    rr: riskPerShare > 0 ? rewardPerShare / riskPerShare : null,
  };
}

export interface Sizing {
  shares: number;
  cost: number;
  remaining: number;
}

export function sizeShares(capital: number, price: number): Sizing {
  if (capital <= 0 || price <= 0) return { shares: 0, cost: 0, remaining: Math.max(capital, 0) };
  // tiny epsilon guards float error e.g. 240 / 1.2
  const shares = Math.floor(capital / price + 1e-9);
  const cost = shares * price;
  return { shares, cost, remaining: capital - cost };
}

export interface LadderRow extends Outcome {
  label: string;
  kind: "move" | "target" | "stop" | "entry";
}

const CENT_MOVES = [1, 0.5, 0.25, 0.1, 0.05, 0.02, 0.01, -0.01, -0.02, -0.05, -0.1, -0.25];
const PCT_MOVES = [50, 25, 20, 15, 10, 5, 2.5, 1, -1, -2.5, -5, -10, -15, -20];

function centLabel(d: number): string {
  const sign = d > 0 ? "+" : "−";
  const a = Math.abs(d);
  return a >= 1 ? `${sign}$${a.toFixed(2)}` : `${sign}${Math.round(a * 100)}¢`;
}

export function ladder(t: TradeInputs, mode: "cents" | "percent"): LadderRow[] {
  const rows: LadderRow[] = [];
  if (t.entry <= 0) return rows;
  if (mode === "cents") {
    for (const d of CENT_MOVES) {
      const p = Math.round((t.entry + d) * 10000) / 10000;
      if (p > 0) rows.push({ ...outcomeAt(t, p), label: centLabel(d), kind: "move" });
    }
  } else {
    for (const pct of PCT_MOVES) {
      const p = Math.round(t.entry * (1 + pct / 100) * 10000) / 10000;
      if (p > 0) rows.push({ ...outcomeAt(t, p), label: `${pct > 0 ? "+" : "−"}${Math.abs(pct)}%`, kind: "move" });
    }
  }
  rows.push({ ...outcomeAt(t, t.entry), label: "Entry", kind: "entry" });
  if (t.target > 0) rows.push({ ...outcomeAt(t, t.target), label: "Target", kind: "target" });
  if (t.stop > 0) rows.push({ ...outcomeAt(t, t.stop), label: "Stop", kind: "stop" });
  return rows.sort((a, b) => b.price - a.price);
}

// ---------- formatters ----------
const usd2 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const usd4 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 4 });
const int = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

// Round away float dust so zero never renders as "-$0.00".
const z = (n: number) => (Math.abs(n) < 0.005 ? 0 : n);
export const fmtMoney = (n: number) => usd2.format(z(n));
export const fmtPrice = (n: number) => usd4.format(z(n));
export const fmtInt = (n: number) => int.format(n);
export const fmtSignedMoney = (n: number) => (z(n) > 0 ? "+" : z(n) < 0 ? "−" : "") + usd2.format(Math.abs(z(n)));
export const fmtSignedPrice = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "") + usd4.format(Math.abs(n));
export const fmtPct = (n: number) => (z(n) > 0 ? "+" : z(n) < 0 ? "−" : "") + Math.abs(z(n)).toFixed(2) + "%";
export const tone = (n: number) => (n > 0 ? "text-profit" : n < 0 ? "text-loss" : "text-muted-foreground");
