import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Panel } from "@/components/calc-ui";
import { fmtSignedMoney } from "@/lib/calc";
import type { LedgerStats } from "@/lib/ledger";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const pad = (n: number) => String(n).padStart(2, "0");
const compact = (n: number) => {
  const a = Math.abs(n);
  const s = a >= 1000 ? `$${(a / 1000).toFixed(1)}k` : `$${a.toFixed(0)}`;
  return (n > 0 ? "+" : n < 0 ? "−" : "") + s;
};

/** Month calendar of daily net P/L; colour intensity scales with the size of the day. Click a day to filter to it. */
export default function CalendarHeatmap({ stats, onPickDay }: { stats?: LedgerStats; onPickDay: (day: string) => void }) {
  const today = stats?.today ?? new Date().toISOString().slice(0, 10);
  const latest = stats?.daily.length ? stats.daily[stats.daily.length - 1].period : today;
  const [cursor, setCursor] = useState<string | null>(null); // "YYYY-MM"
  const month = cursor ?? latest.slice(0, 7);
  const [y, m] = month.split("-").map(Number);

  const byDay = useMemo(() => new Map((stats?.daily ?? []).map((d) => [d.period, d])), [stats]);
  const maxAbs = useMemo(() => Math.max(1, ...(stats?.daily ?? []).map((d) => Math.abs(d.net_pl))), [stats]);

  const first = new Date(Date.UTC(y, m - 1, 1));
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7; // Monday-first
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => `${month}-${pad(i + 1)}`)];
  while (cells.length % 7) cells.push(null);
  const weeks = Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));

  const monthDays = (stats?.daily ?? []).filter((d) => d.period.startsWith(month));
  const monthNet = monthDays.reduce((s, d) => s + d.net_pl, 0);
  const green = monthDays.filter((d) => d.net_pl > 0).length;
  const red = monthDays.filter((d) => d.net_pl < 0).length;
  const best = monthDays.reduce<(typeof monthDays)[number] | null>((b, d) => (!b || d.net_pl > b.net_pl ? d : b), null);
  const worst = monthDays.reduce<(typeof monthDays)[number] | null>((b, d) => (!b || d.net_pl < b.net_pl ? d : b), null);

  const shift = (delta: number) => {
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    setCursor(`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`);
  };
  const label = first.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

  return (
    <Panel
      title="Trading Days"
      kicker="Calendar"
      testId="calendar-panel"
      action={
        <div className="flex items-center gap-1">
          <button data-testid="calendar-prev-button" aria-label="Previous month" onClick={() => shift(-1)} className="rounded-md border p-1.5 transition-colors duration-150 hover:bg-muted">
            <ChevronLeft className="size-4" />
          </button>
          <span data-testid="calendar-month-label" className="w-36 text-center font-heading text-sm font-semibold">{label}</span>
          <button data-testid="calendar-next-button" aria-label="Next month" onClick={() => shift(1)} className="rounded-md border p-1.5 transition-colors duration-150 hover:bg-muted">
            <ChevronRight className="size-4" />
          </button>
        </div>
      }
    >
      <div className="mb-4 flex flex-wrap gap-x-6 gap-y-1 font-mono text-xs tabular-nums text-muted-foreground" data-testid="calendar-month-summary">
        <span>Month <b className={monthNet > 0 ? "text-profit" : monthNet < 0 ? "text-loss" : ""}>{fmtSignedMoney(monthNet)}</b></span>
        <span><b className="text-profit">{green}</b> green · <b className="text-loss">{red}</b> red days</span>
        {best && best.net_pl > 0 && <span>Best <b className="text-profit">{best.period.slice(5)} {fmtSignedMoney(best.net_pl)}</b></span>}
        {worst && worst.net_pl < 0 && <span>Worst <b className="text-loss">{worst.period.slice(5)} {fmtSignedMoney(worst.net_pl)}</b></span>}
      </div>
      <div className="grid grid-cols-[repeat(7,minmax(0,1fr))_minmax(0,1.1fr)] gap-1.5 text-center">
        {WEEKDAYS.map((d) => (
          <div key={d} className="pb-1 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">{d}</div>
        ))}
        <div className="pb-1 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Week</div>
        {weeks.map((wk, wi) => {
          const wkNet = wk.reduce((s, d) => s + (d ? byDay.get(d)?.net_pl ?? 0 : 0), 0);
          const wkHas = wk.some((d) => d && byDay.has(d));
          return [
            ...wk.map((d, di) => {
              if (!d) return <div key={`e-${wi}-${di}`} />;
              const b = byDay.get(d);
              const alpha = b ? 0.18 + 0.62 * Math.min(1, Math.abs(b.net_pl) / maxAbs) : 0;
              const color = b ? (b.net_pl >= 0 ? "var(--profit)" : "var(--loss)") : undefined;
              return (
                <button
                  key={d}
                  data-testid={`calendar-day-${d}`}
                  disabled={!b}
                  onClick={() => b && onPickDay(d)}
                  title={b ? `${d}: ${fmtSignedMoney(b.net_pl)} · ${b.trades} trade${b.trades === 1 ? "" : "s"}` : d}
                  className={cn(
                    "relative flex aspect-square min-h-12 flex-col items-start justify-between overflow-hidden rounded-md border p-1.5 text-left transition-[transform,border-color] duration-150 sm:aspect-[4/3]",
                    b ? "cursor-pointer hover:-translate-y-0.5 hover:border-foreground/40" : "bg-metric/40",
                    d === today && "ring-1 ring-primary",
                  )}
                >
                  {b && <span className="absolute inset-0" style={{ background: color, opacity: alpha }} />}
                  <span className="relative font-mono text-[10px] text-muted-foreground">{Number(d.slice(8))}</span>
                  {b && (
                    <span className="relative w-full">
                      <span className="block truncate font-mono text-[11px] font-semibold tabular-nums sm:text-xs">{compact(b.net_pl)}</span>
                      <span className="hidden font-mono text-[9px] text-foreground/70 sm:block">{b.trades} tr</span>
                    </span>
                  )}
                </button>
              );
            }),
            <div
              key={`w-${wi}`}
              data-testid={`calendar-week-${wi}`}
              className={cn(
                "flex items-center justify-center rounded-md bg-metric font-mono text-[11px] font-semibold tabular-nums",
                wkHas ? (wkNet > 0 ? "text-profit" : wkNet < 0 ? "text-loss" : "") : "text-muted-foreground/50",
              )}
            >
              {wkHas ? compact(wkNet) : "—"}
            </div>,
          ];
        })}
      </div>
    </Panel>
  );
}
