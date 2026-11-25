import { ShieldAlert } from "lucide-react";
import { Metric, Panel } from "@/components/calc-ui";
import { fmtMoney, fmtPct, fmtPrice, fmtSignedMoney, risk } from "@/lib/calc";
import type { TradeInputs } from "@/lib/calc";
import { cn } from "@/lib/utils";

function rrTone(rr: number | null) {
  if (rr === null || rr < 1) return "text-loss";
  if (rr < 2) return "text-warn";
  return "text-profit";
}

export default function RiskCard({ t }: { t: TradeInputs }) {
  const r = risk(t);
  const invalid = t.stop >= t.entry && t.entry > 0;
  const rrText = r.rr === null ? "—" : `${r.rr.toFixed(2)} : 1`;
  // gauge: reward share of (risk + reward) span
  const span = Math.max(r.riskPerShare, 0) + Math.max(r.rewardPerShare, 0);
  const riskW = span > 0 ? (Math.max(r.riskPerShare, 0) / span) * 100 : 50;

  return (
    <Panel
      title="Risk"
      kicker="03 · Stop & R:R"
      delay={0.1}
      testId="risk-panel"
      action={<ShieldAlert className="size-5 text-loss" />}
    >
      {invalid && (
        <p data-testid="risk-warning" className="mb-4 rounded-md bg-loss-soft px-3 py-2 text-sm text-loss">
          Stop loss should be below the entry price for a long trade.
        </p>
      )}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Metric label="Risk / Share" value={fmtPrice(r.riskPerShare)} testId="risk-per-share-output" valueClass="text-loss" sub={`${fmtPrice(t.entry)} − ${fmtPrice(t.stop)}`} />
        <Metric label="Total Risk" value={fmtMoney(r.totalRisk)} testId="total-risk-output" valueClass="text-loss" sub="loss at stop incl. fees" />
        <Metric label="Risk %" value={fmtPct(-r.riskPct)} testId="risk-pct-output" valueClass="text-loss" sub="of total cost" />
        <Metric label="Reward : Risk" value={rrText} testId="rr-ratio-output" valueClass={rrTone(r.rr)} sub={<>reward <span data-testid="total-reward-output">{fmtSignedMoney(r.totalReward)}</span></>} />
      </div>
      <div className="mt-5">
        <div className="mb-1.5 flex justify-between font-mono text-[11px] uppercase tracking-widest text-muted-foreground">
          <span>Stop {fmtPrice(t.stop)}</span>
          <span>Entry {fmtPrice(t.entry)}</span>
          <span>Target {fmtPrice(t.target)}</span>
        </div>
        <div data-testid="risk-gauge" className="flex h-2.5 overflow-hidden rounded-full bg-muted">
          <div className="bg-loss transition-[width] duration-300" style={{ width: `${riskW}%` }} />
          <div className={cn("bg-profit transition-[width] duration-300")} style={{ width: `${100 - riskW}%` }} />
        </div>
      </div>
    </Panel>
  );
}
