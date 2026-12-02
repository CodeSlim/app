import { X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EMPTY_FILTERS } from "@/lib/ledger";
import type { LedgerFilters, LedgerMeta } from "@/lib/ledger";
import { cn } from "@/lib/utils";

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Date presets anchored on the server's "today" (Mon–Sun weeks). */
function quickRanges(today: string) {
  const t = new Date(today + "T00:00:00Z");
  const monday = new Date(t);
  monday.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
  const lastMon = new Date(monday);
  lastMon.setUTCDate(monday.getUTCDate() - 7);
  const lastSun = new Date(monday);
  lastSun.setUTCDate(monday.getUTCDate() - 1);
  return [
    { label: "Today", from: today, to: today },
    { label: "This week", from: iso(monday), to: today },
    { label: "Last week", from: iso(lastMon), to: iso(lastSun) },
    { label: "This month", from: today.slice(0, 8) + "01", to: today },
  ];
}

const ALL = "__all__";
const lbl = "text-[11px] font-semibold uppercase tracking-widest text-muted-foreground";

export default function LedgerFiltersBar({
  filters,
  onChange,
  meta,
  today,
}: {
  filters: LedgerFilters;
  onChange: (f: LedgerFilters) => void;
  meta?: LedgerMeta;
  today?: string;
}) {
  const set = (k: keyof LedgerFilters, v: string) => onChange({ ...filters, [k]: v === ALL ? "" : v });
  const active = Object.values(filters).some(Boolean);
  const ranges = today ? quickRanges(today) : [];

  return (
    <section data-testid="ledger-filters" className="space-y-3 rounded-xl border bg-card p-4">
      {ranges.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className={lbl}>Quick range</span>
          {ranges.map((r) => {
            const on = filters.date_from === r.from && filters.date_to === r.to;
            return (
              <button
                key={r.label}
                data-testid={`filter-range-${r.label.toLowerCase().replace(/\s+/g, "-")}`}
                onClick={() => onChange({ ...filters, date_from: on ? "" : r.from, date_to: on ? "" : r.to })}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-medium transition-[background-color,border-color,color] duration-150",
                  on ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:border-primary hover:text-foreground",
                )}
              >
                {r.label}
              </button>
            );
          })}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
      <div className="col-span-2 space-y-1.5 md:col-span-1">
        <Label htmlFor="filter-ticker" className={lbl}>Ticker</Label>
        <Input
          id="filter-ticker"
          data-testid="filter-ticker-input"
          list="filter-ticker-options"
          placeholder="All"
          value={filters.ticker}
          onChange={(e) => set("ticker", e.target.value.toUpperCase())}
          className="font-mono uppercase"
        />
        <datalist id="filter-ticker-options">
          {meta?.tickers.map((t) => <option key={t} value={t} />)}
        </datalist>
      </div>
      <div className="space-y-1.5">
        <Label className={lbl}>Setup</Label>
        <Select value={filters.setup || ALL} onValueChange={(v: string) => set("setup", v)}>
          <SelectTrigger data-testid="filter-setup-select" className="w-full">
            <SelectValue>{(v) => (v === ALL || !v ? "All setups" : (v as string))}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All setups</SelectItem>
            {meta?.setup_types.map((s) => (
              <SelectItem key={s} value={s}>{s}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label className={lbl}>Tag</Label>
        <Select value={filters.tag || ALL} onValueChange={(v: string) => set("tag", v)}>
          <SelectTrigger data-testid="filter-tag-select" className="w-full">
            <SelectValue>{(v) => (v === ALL || !v ? "All tags" : (v as string))}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All tags</SelectItem>
            {meta?.tags.map((t) => (
              <SelectItem key={t} value={t}>{t}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="filter-from" className={lbl}>From</Label>
        <Input id="filter-from" data-testid="filter-date-from" type="date" value={filters.date_from} onChange={(e) => set("date_from", e.target.value)} className="font-mono" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="filter-to" className={lbl}>To</Label>
        <Input id="filter-to" data-testid="filter-date-to" type="date" value={filters.date_to} onChange={(e) => set("date_to", e.target.value)} className="font-mono" />
      </div>
      <div className="flex items-end">
        <button
          data-testid="filter-clear-button"
          disabled={!active}
          onClick={() => onChange(EMPTY_FILTERS)}
          className="flex h-9 w-full items-center justify-center gap-1.5 rounded-md border text-xs font-medium text-muted-foreground transition-[color,border-color] duration-150 hover:border-primary hover:text-foreground disabled:opacity-40"
        >
          <X className="size-3.5" /> Clear filters
        </button>
      </div>
      </div>
    </section>
  );
}
