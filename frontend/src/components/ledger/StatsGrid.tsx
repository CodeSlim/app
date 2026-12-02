import { Metric } from "@/components/calc-ui";
import { fmtMoney, fmtSignedMoney, tone } from "@/lib/calc";
import type { LedgerStats } from "@/lib/ledger";
import { cn } from "@/lib/utils";

export default function StatsGrid({ stats }: { stats?: LedgerStats }) {
  const s = stats;
  const v = (fn: (x: LedgerStats) => string) => (s ? fn(s) : "—");
  return (
    <section data-testid="ledger-stats" className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <Metric
          big
          label="Realized Net P/L"
          testId="stat-total-net"
          value={v((x) => fmtSignedMoney(x.total_net_pl))}
          valueClass={s ? tone(s.total_net_pl) : ""}
          sub={s ? `gross ${fmtSignedMoney(s.total_gross_pl)} · fees ${fmtMoney(s.total_fees)}` : undefined}
          className="bg-card"
        />
        <Metric
          big
          label="This Week"
          testId="stat-week-net"
          value={v((x) => fmtSignedMoney(x.week_net_pl))}
          valueClass={s ? tone(s.week_net_pl) : ""}
          sub="Mon–Sun, current week"
          className="bg-card"
        />
        <Metric
          big
          label="This Month"
          testId="stat-month-net"
          value={v((x) => fmtSignedMoney(x.month_net_pl))}
          valueClass={s ? tone(s.month_net_pl) : ""}
          sub={s ? `month of ${s.today.slice(0, 7)}` : undefined}
          className="bg-card"
        />
      </div>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
        <Metric label="Total Trades" testId="stat-total-trades" value={v((x) => String(x.total_trades))} sub={s ? `${s.wins}W · ${s.losses}L` : undefined} />
        <Metric
          label="Win Rate"
          testId="stat-win-rate"
          value={v((x) => `${x.win_rate.toFixed(1)}%`)}
          valueClass={s ? (s.win_rate >= 50 ? "text-profit" : "text-warn") : ""}
          sub={s ? `profit factor ${s.profit_factor === null ? "—" : s.profit_factor.toFixed(2)}` : undefined}
        />
        <Metric label="Avg Winner" testId="stat-avg-winner" value={v((x) => fmtSignedMoney(x.avg_winner))} valueClass="text-profit" />
        <Metric label="Avg Loser" testId="stat-avg-loser" value={v((x) => fmtSignedMoney(x.avg_loser))} valueClass="text-loss" />
        <Metric label="Largest Gain" testId="stat-largest-gain" value={v((x) => fmtSignedMoney(x.largest_gain))} valueClass="text-profit" />
        <Metric label="Largest Loss" testId="stat-largest-loss" value={v((x) => fmtSignedMoney(x.largest_loss))} valueClass="text-loss" />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Metric
          label="Open Positions"
          testId="stat-open-positions"
          value={v((x) => String(x.open_positions))}
          sub={s ? `cost basis ${fmtMoney(s.open_cost_basis)}` : undefined}
          className="border-primary/30"
        />
        <Metric
          label="Unrealized P/L"
          testId="stat-unrealized"
          value={v((x) => fmtSignedMoney(x.total_unrealized_pl))}
          valueClass={s ? tone(s.total_unrealized_pl) : ""}
          sub={s && s.open_positions > s.open_priced ? `${s.open_positions - s.open_priced} without a current price` : "from your current prices"}
          className="border-primary/30"
        />
        <Metric
          label="Open Market Value"
          testId="stat-open-market-value"
          value={v((x) => fmtMoney(x.open_market_value))}
          sub="not included in realized stats"
          className="border-primary/30"
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Metric label="Realized Gain/Loss" testId="stat-realized" value={v((x) => fmtSignedMoney(x.total_realized))} valueClass={s ? tone(s.total_realized) : ""} />
        <Metric
          label="Wash Sale Adjustments"
          testId="stat-wash-adjustment"
          value={v((x) => fmtMoney(x.total_wash_adjustment))}
          sub={
            s && s.wash_sale_flags > 0 ? (
              <span data-testid="stat-wash-flags" className="text-warn">
                {s.wash_sale_flags} possible wash sale{s.wash_sale_flags > 1 ? "s" : ""} flagged
              </span>
            ) : (
              "disallowed losses added back"
            )
          }
        />
        <Metric
          label="Adjusted Realized"
          testId="stat-adjusted-realized"
          value={v((x) => fmtSignedMoney(x.total_adjusted_realized))}
          valueClass={cn(s ? tone(s.total_adjusted_realized) : "")}
          sub="realized + wash sale adj."
        />
      </div>
    </section>
  );
}
