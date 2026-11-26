import { useState } from "react";
import { Panel } from "@/components/calc-ui";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fmtSignedMoney, tone } from "@/lib/calc";
import type { GroupPerf, LedgerStats } from "@/lib/ledger";
import { cn } from "@/lib/utils";

export default function PerformancePanel({ stats }: { stats?: LedgerStats }) {
  const [view, setView] = useState<"setup" | "tag">("setup");
  const rows: GroupPerf[] = (view === "setup" ? stats?.by_setup : stats?.by_tag) ?? [];
  const maxAbs = Math.max(1, ...rows.map((r) => Math.abs(r.net_pl)));

  return (
    <Panel
      title="Setup Performance"
      kicker="What works"
      testId="performance-panel"
      action={
        <Tabs value={view} onValueChange={(v) => setView(v as "setup" | "tag")}>
          <TabsList>
            <TabsTrigger value="setup" data-testid="performance-tab-setup">By setup</TabsTrigger>
            <TabsTrigger value="tag" data-testid="performance-tab-tag">By tag</TabsTrigger>
          </TabsList>
        </Tabs>
      }
    >
      {rows.length === 0 ? (
        <p data-testid="performance-empty" className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">
          {view === "setup" ? "Add a setup type to your trades to compare them here." : "Tag your trades to compare them here."}
        </p>
      ) : (
        <div className="space-y-1" data-testid="performance-list">
          <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,2fr)_4rem_4.5rem_6.5rem] gap-3 px-2 pb-1 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
            <span>{view === "setup" ? "Setup" : "Tag"}</span>
            <span>Net P/L</span>
            <span className="text-right">Trades</span>
            <span className="text-right">Win %</span>
            <span className="text-right">Avg / trade</span>
          </div>
          {rows.map((r, i) => (
            <div
              key={r.name}
              data-testid={`performance-row-${i}`}
              className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,2fr)_4rem_4.5rem_6.5rem] items-center gap-3 rounded-md px-2 py-2 font-mono text-[13px] tabular-nums transition-colors duration-150 hover:bg-muted"
            >
              <span className="truncate font-sans text-sm font-medium" title={r.name}>{r.name}</span>
              <div className="flex items-center gap-2">
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                  <div
                    className={cn("h-full rounded-full transition-[width] duration-300", r.net_pl >= 0 ? "bg-profit" : "bg-loss")}
                    style={{ width: `${(Math.abs(r.net_pl) / maxAbs) * 100}%` }}
                  />
                </div>
                <span className={cn("w-24 text-right font-semibold", tone(r.net_pl))}>{fmtSignedMoney(r.net_pl)}</span>
              </div>
              <span className="text-right text-muted-foreground">{r.trades}</span>
              <span className={cn("text-right", r.win_rate >= 50 ? "text-profit" : "text-warn")}>{r.win_rate.toFixed(0)}%</span>
              <span className={cn("text-right", tone(r.avg_pl))}>{fmtSignedMoney(r.avg_pl)}</span>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}
