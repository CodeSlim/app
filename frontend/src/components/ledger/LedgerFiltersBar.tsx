import { X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EMPTY_FILTERS } from "@/lib/ledger";
import type { LedgerFilters, LedgerMeta } from "@/lib/ledger";

const ALL = "__all__";
const lbl = "text-[11px] font-semibold uppercase tracking-widest text-muted-foreground";

export default function LedgerFiltersBar({
  filters,
  onChange,
  meta,
}: {
  filters: LedgerFilters;
  onChange: (f: LedgerFilters) => void;
  meta?: LedgerMeta;
}) {
  const set = (k: keyof LedgerFilters, v: string) => onChange({ ...filters, [k]: v === ALL ? "" : v });
  const active = Object.values(filters).some(Boolean);

  return (
    <section data-testid="ledger-filters" className="grid grid-cols-2 gap-3 rounded-xl border bg-card p-4 md:grid-cols-6">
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
    </section>
  );
}
