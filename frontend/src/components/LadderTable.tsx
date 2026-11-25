import { useState } from "react";
import { Panel } from "@/components/calc-ui";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmtMoney, fmtPct, fmtPrice, fmtSignedMoney, ladder, tone } from "@/lib/calc";
import type { LadderRow, TradeInputs } from "@/lib/calc";
import { cn } from "@/lib/utils";

const KIND_STYLE: Record<LadderRow["kind"], string> = {
  move: "",
  entry: "bg-primary/10",
  target: "bg-profit-soft/70",
  stop: "bg-loss-soft/70",
};

const BADGE: Record<Exclude<LadderRow["kind"], "move">, string> = {
  entry: "bg-primary text-primary-foreground",
  target: "bg-profit text-background",
  stop: "bg-loss text-background",
};

export default function LadderTable({ t }: { t: TradeInputs }) {
  const [mode, setMode] = useState<"cents" | "percent">("cents");
  const rows = ladder(t, mode);

  return (
    <Panel
      title="Price Movement Ladder"
      kicker="04 · Scenarios"
      delay={0.15}
      testId="ladder-panel"
      action={
        <Tabs value={mode} onValueChange={(v) => setMode(v as "cents" | "percent")}>
          <TabsList>
            <TabsTrigger value="cents" data-testid="ladder-tab-cents">¢ / $ moves</TabsTrigger>
            <TabsTrigger value="percent" data-testid="ladder-tab-percent">% moves</TabsTrigger>
          </TabsList>
        </Tabs>
      }
    >
      <div className="rounded-lg border">
        <Table data-testid="ladder-table" className="font-mono text-sm tabular-nums">
          <TableHeader>
            <TableRow className="text-[11px] uppercase tracking-widest">
              <TableHead>Move</TableHead>
              <TableHead className="text-right">Price</TableHead>
              <TableHead className="text-right">Price Δ%</TableHead>
              <TableHead className="text-right">Total (Sell)</TableHead>
              <TableHead className="text-right">P / L</TableHead>
              <TableHead className="text-right">Return %</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="py-8 text-center text-muted-foreground" data-testid="ladder-empty">
                  Enter an entry price to see scenarios.
                </TableCell>
              </TableRow>
            )}
            {rows.map((r, i) => (
              <TableRow
                key={`${r.kind}-${r.label}-${i}`}
                data-testid={`ladder-row-${r.kind === "move" ? i : r.kind}`}
                className={cn("transition-colors duration-150", KIND_STYLE[r.kind])}
              >
                <TableCell>
                  {r.kind === "move" ? (
                    <span className={tone(r.priceChangePct)}>{r.label}</span>
                  ) : (
                    <span className={cn("rounded px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider", BADGE[r.kind])}>{r.label}</span>
                  )}
                </TableCell>
                <TableCell className="text-right">{fmtPrice(r.price)}</TableCell>
                <TableCell className={cn("text-right", tone(r.priceChangePct))}>{fmtPct(r.priceChangePct)}</TableCell>
                <TableCell className="text-right">{fmtMoney(r.sale)}</TableCell>
                <TableCell className={cn("text-right font-semibold", tone(r.pl))}>{fmtSignedMoney(r.pl)}</TableCell>
                <TableCell className={cn("text-right font-semibold", tone(r.returnPct))}>{fmtPct(r.returnPct)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">Price Δ% is the raw price move from entry. Return % is net profit/loss after fees ÷ total cost.</p>
    </Panel>
  );
}
