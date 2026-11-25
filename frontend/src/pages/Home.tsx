import { useState } from "react";
import Header from "@/components/Header";
import TradeInputs from "@/components/TradeInputs";
import type { TradeForm } from "@/components/TradeInputs";
import ProjectionCard from "@/components/ProjectionCard";
import RiskCard from "@/components/RiskCard";
import LadderTable from "@/components/LadderTable";
import ShareSizer from "@/components/ShareSizer";
import { Toaster } from "@/components/ui/sonner";
import { fmtPct, fmtPrice, fmtSignedMoney, num, outcomeAt, risk, tone } from "@/lib/calc";
import type { TradeInputs as Trade } from "@/lib/calc";
import { useThemeMode } from "@/lib/theme";
import { cn } from "@/lib/utils";

const DEFAULT_FORM: TradeForm = { entry: "1.03", target: "1.25", stop: "0.98", shares: "5000", fee: "0", feeMode: "flat" };

export default function Home() {
  const { mode, setMode, resolved } = useThemeMode();
  const [form, setForm] = useState<TradeForm>(DEFAULT_FORM);

  const t: Trade = {
    entry: num(form.entry),
    target: num(form.target),
    stop: num(form.stop),
    shares: Math.max(0, Math.floor(num(form.shares))),
    fee: num(form.fee),
    feeMode: form.feeMode,
  };
  const o = outcomeAt(t, t.target);
  const r = risk(t);

  return (
    <div className="min-h-screen">
      <Header mode={mode} resolved={resolved} onMode={setMode} />

      <div data-testid="summary-strip" className="border-b bg-card/60">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2 font-mono text-xs tabular-nums sm:px-6 lg:px-8">
          <span className="flex items-center gap-2 text-muted-foreground">
            <span className="size-1.5 rounded-full bg-profit animate-pulse-dot" /> LIVE
          </span>
          <span>ENTRY <b>{fmtPrice(t.entry)}</b></span>
          <span>TARGET <b>{fmtPrice(t.target)}</b></span>
          <span>STOP <b>{fmtPrice(t.stop)}</b></span>
          <span>P/L <b className={tone(o.pl)}>{fmtSignedMoney(o.pl)} ({fmtPct(o.returnPct)})</b></span>
          <span>R:R <b className={cn(r.rr !== null && r.rr >= 2 ? "text-profit" : "text-warn")}>{r.rr === null ? "—" : r.rr.toFixed(2)}</b></span>
        </div>
      </div>

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="mb-8 max-w-2xl">
          <h2 className="font-heading text-3xl font-bold tracking-tight sm:text-4xl">Plan the trade before you take it.</h2>
          <p className="mt-2 text-muted-foreground">
            Project profit, percent gain and risk from your entry, target, stop and share count — fees included.
          </p>
        </div>

        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-4 lg:sticky lg:top-20">
            <TradeInputs form={form} onChange={setForm} />
            <ShareSizer onApply={(shares, price) => setForm((f) => ({ ...f, shares: String(shares), entry: price }))} />
          </div>
          <div className="space-y-6 lg:col-span-8">
            <ProjectionCard t={t} />
            <RiskCard t={t} />
            <LadderTable t={t} />
          </div>
        </div>
      </main>

      <footer className="border-t py-6 text-center font-mono text-[11px] uppercase tracking-widest text-muted-foreground">
        Projections are estimates for planning only — not financial advice.
      </footer>
      <Toaster richColors />
    </div>
  );
}
