import { useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Panel } from "@/components/calc-ui";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fmtSignedMoney } from "@/lib/calc";
import type { LedgerStats } from "@/lib/ledger";

type View = "equity" | "monthly" | "weekly";

const axis = { stroke: "var(--muted-foreground)", fontSize: 11, fontFamily: "var(--font-mono)" };
const tooltipStyle = {
  background: "var(--popover)",
  border: "1px solid var(--border)",
  borderRadius: 8,
  fontFamily: "var(--font-mono)",
  fontSize: 12,
  color: "var(--popover-foreground)",
};
const compact = (n: number) => (Math.abs(n) >= 1000 ? `$${(n / 1000).toFixed(1)}k` : `$${n.toFixed(0)}`);

export default function PnlChart({ stats }: { stats?: LedgerStats }) {
  const [view, setView] = useState<View>("equity");
  const empty = !stats || stats.total_trades === 0;
  const buckets = view === "monthly" ? stats?.monthly ?? [] : stats?.weekly ?? [];

  return (
    <Panel
      title="P&L Over Time"
      kicker="Performance"
      testId="pnl-chart-panel"
      action={
        <Tabs value={view} onValueChange={(v) => setView(v as View)}>
          <TabsList>
            <TabsTrigger value="equity" data-testid="chart-tab-equity">Equity</TabsTrigger>
            <TabsTrigger value="monthly" data-testid="chart-tab-monthly">Monthly</TabsTrigger>
            <TabsTrigger value="weekly" data-testid="chart-tab-weekly">Weekly</TabsTrigger>
          </TabsList>
        </Tabs>
      }
    >
      <div data-testid="pnl-chart" className="h-64">
        {empty ? (
          <div className="grid h-full place-items-center rounded-lg border border-dashed text-sm text-muted-foreground" data-testid="pnl-chart-empty">
            Log trades to see your P&amp;L curve.
          </div>
        ) : view === "equity" ? (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={stats.equity} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="eq" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="var(--primary)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="var(--border)" vertical={false} />
              <XAxis dataKey="date" tick={axis} tickLine={false} axisLine={false} minTickGap={24} />
              <YAxis tick={axis} tickLine={false} axisLine={false} tickFormatter={compact} width={56} />
              <Tooltip
                contentStyle={tooltipStyle}
                formatter={(value: number, name: string) => [fmtSignedMoney(value), name === "cumulative" ? "Cumulative" : "Day"]}
              />
              <Area type="monotone" dataKey="cumulative" stroke="var(--primary)" strokeWidth={2} fill="url(#eq)" />
            </AreaChart>
          </ResponsiveContainer>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={buckets} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="var(--border)" vertical={false} />
              <XAxis dataKey="period" tick={axis} tickLine={false} axisLine={false} minTickGap={16} />
              <YAxis tick={axis} tickLine={false} axisLine={false} tickFormatter={compact} width={56} />
              <Tooltip
                contentStyle={tooltipStyle}
                cursor={{ fill: "var(--muted)" }}
                labelFormatter={(label: string) => (view === "weekly" ? `Week of ${label}` : label)}
                formatter={(value: number) => [fmtSignedMoney(value), "Net P/L"]}
              />
              <Bar dataKey="net_pl" radius={[4, 4, 0, 0]}>
                {buckets.map((b) => (
                  <Cell key={b.period} fill={b.net_pl >= 0 ? "var(--profit)" : "var(--loss)"} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </Panel>
  );
}
