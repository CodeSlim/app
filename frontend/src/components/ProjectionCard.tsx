import { TrendingDown, TrendingUp } from "lucide-react";
import { Metric, Panel } from "@/components/calc-ui";
import {
  breakEven,
  fmtMoney,
  fmtPct,
  fmtPrice,
  fmtSignedMoney,
  fmtSignedPrice,
  outcomeAt,
  sideFee,
  tone,
  totalCost,
} from "@/lib/calc";
import type { TradeInputs } from "@/lib/calc";
import { cn } from "@/lib/utils";

export default function ProjectionCard({ t }: { t: TradeInputs }) {
  const cost = totalCost(t);
  const o = outcomeAt(t, t.target);
  const fees = sideFee(t, t.entry) + sideFee(t, t.target);
  const up = o.pl >= 0;
  const Icon = up ? TrendingUp : TrendingDown;

  return (
    <Panel
      title="Projection"
      kicker="02 · Buy → Sell"
      delay={0.05}
      testId="projection-panel"
      action={
        <span
          data-testid="projection-direction-badge"
          className={cn(
            "flex items-center gap-1.5 rounded-full px-3 py-1 font-mono text-xs font-semibold",
            up ? "bg-profit-soft text-profit" : "bg-loss-soft text-loss",
          )}
        >
          <Icon className="size-3.5" />
          {fmtPct(o.priceChangePct)} move
        </span>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Metric
          big
          label="Profit / Loss"
          value={fmtSignedMoney(o.pl)}
          valueClass={tone(o.pl)}
          testId="profit-loss-output"
          sub={`${fmtSignedPrice(t.target - t.entry)} / share`}
          className={up ? "border-profit/30" : "border-loss/30"}
        />
        <Metric
          big
          label="Percent Gain / Loss"
          value={fmtPct(o.returnPct)}
          valueClass={tone(o.returnPct)}
          testId="percent-gain-loss-output"
          sub={<>Price move <span data-testid="price-change-pct-output">{fmtPct(o.priceChangePct)}</span></>}
          className={up ? "border-profit/30" : "border-loss/30"}
        />
      </div>
      <div className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Metric label="Total Cost (Buy)" value={fmtMoney(cost)} testId="total-cost-output" sub={`${fmtPrice(t.entry)} × ${t.shares.toLocaleString()}`} />
        <Metric label="Total (Sell)" value={fmtMoney(o.sale)} testId="total-sale-output" sub={`${fmtPrice(t.target)} × ${t.shares.toLocaleString()}`} />
        <Metric label="Total Fees" value={fmtMoney(fees)} testId="total-fees-output" sub="buy + sell" />
        <Metric label="Break-even" value={fmtPrice(breakEven(t))} testId="break-even-output" sub="sell price after fees" />
      </div>
    </Panel>
  );
}
