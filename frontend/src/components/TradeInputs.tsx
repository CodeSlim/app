import { RotateCcw } from "lucide-react";
import { NumField, Panel } from "@/components/calc-ui";
import type { FeeMode } from "@/lib/calc";
import { cn } from "@/lib/utils";

export interface TradeForm {
  entry: string;
  target: string;
  stop: string;
  shares: string;
  fee: string;
  feeMode: FeeMode;
}

const PRESETS: { name: string; form: TradeForm }[] = [
  { name: "Penny breakout", form: { entry: "1.03", target: "1.25", stop: "0.98", shares: "5000", fee: "0", feeMode: "flat" } },
  { name: "Swing trade", form: { entry: "48.50", target: "55", stop: "46", shares: "200", fee: "4.95", feeMode: "flat" } },
  { name: "Large cap", form: { entry: "182.40", target: "195", stop: "176", shares: "50", fee: "0.1", feeMode: "percent" } },
];

export default function TradeInputs({ form, onChange }: { form: TradeForm; onChange: (f: TradeForm) => void }) {
  const set = (k: keyof TradeForm) => (v: string) => onChange({ ...form, [k]: v });

  return (
    <Panel
      title="Trade Inputs"
      kicker="01 · Parameters"
      testId="trade-inputs-panel"
      action={
        <button
          data-testid="trade-inputs-clear-button"
          onClick={() => onChange({ entry: "", target: "", stop: "", shares: "", fee: "", feeMode: form.feeMode })}
          className="flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium text-muted-foreground transition-[border-color,color] duration-150 hover:border-primary hover:text-foreground"
        >
          <RotateCcw className="size-3" /> Clear
        </button>
      }
    >
      <div className="mb-5 flex flex-wrap gap-2">
        {PRESETS.map((p, i) => (
          <button
            key={p.name}
            data-testid={`preset-${i}`}
            onClick={() => onChange(p.form)}
            className="rounded-full border px-3 py-1 text-xs font-medium text-muted-foreground transition-[border-color,color,background-color] duration-150 hover:border-primary hover:text-foreground"
          >
            {p.name}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-4">
        <NumField id="entry-price" label="Entry / Buy" prefix="$" value={form.entry} onChange={set("entry")} />
        <NumField id="sell-target" label="Sell / Target" prefix="$" value={form.target} onChange={set("target")} />
        <NumField id="stop-loss" label="Stop Loss" prefix="$" value={form.stop} onChange={set("stop")} />
        <NumField id="share-count" label="Shares" step="1" value={form.shares} onChange={set("shares")} />
      </div>

      <div className="mt-5 rounded-lg border border-dashed p-4">
        <div className="mb-3 flex items-center justify-between">
          <p className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">Commission / Fees</p>
          <div className="flex rounded-md border bg-card p-0.5" role="radiogroup" aria-label="Fee type">
            {(["flat", "percent"] as const).map((m) => (
              <button
                key={m}
                role="radio"
                aria-checked={form.feeMode === m}
                data-testid={`fee-mode-${m}`}
                onClick={() => onChange({ ...form, feeMode: m })}
                className={cn(
                  "rounded px-2.5 py-1 font-mono text-xs transition-[background-color,color] duration-150",
                  form.feeMode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {m === "flat" ? "$ flat" : "% value"}
              </button>
            ))}
          </div>
        </div>
        <NumField
          id="commission"
          label={form.feeMode === "flat" ? "Per trade (each side)" : "% of trade value (each side)"}
          prefix={form.feeMode === "flat" ? "$" : undefined}
          suffix={form.feeMode === "percent" ? "%" : undefined}
          value={form.fee}
          onChange={set("fee")}
          hint="Applied on both the buy and the sell."
        />
      </div>
    </Panel>
  );
}
