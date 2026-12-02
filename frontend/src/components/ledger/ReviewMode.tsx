import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ChevronLeft, ChevronRight, ImageOff, Pencil, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { apiBlob } from "@/lib/api";
import { fmtInt, fmtMoney, fmtPct, fmtPrice, fmtSignedMoney, tone } from "@/lib/calc";
import type { Trade } from "@/lib/ledger";
import { cn } from "@/lib/utils";

function Chart({ trade }: { trade: Trade }) {
  const q = useQuery({
    queryKey: ["ledger", "shot", trade.id],
    queryFn: () => apiBlob(`/trades/${trade.id}/screenshot`),
    enabled: trade.has_screenshot,
    staleTime: 5 * 60_000,
  });
  const url = useMemo(() => (q.data ? URL.createObjectURL(q.data) : null), [q.data]);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);
  if (!trade.has_screenshot)
    return (
      <div data-testid="review-no-chart" className="flex h-full flex-col items-center justify-center gap-2 text-sm text-white/50">
        <ImageOff className="size-8" /> No chart screenshot for this trade
      </div>
    );
  if (!url) return <div className="flex h-full items-center justify-center text-sm text-white/50">Loading chart…</div>;
  return <img data-testid="review-chart" src={url} alt={`${trade.ticker} chart`} className="h-full w-full object-contain" />;
}

/** Full-screen, keyboard-driven walk through trades (oldest → newest): ← / → to move, E to edit, Esc to close. */
export default function ReviewMode({
  trades,
  onClose,
  onEdit,
}: {
  trades: Trade[];
  onClose: () => void;
  onEdit: (t: Trade) => void;
}) {
  const ordered = useMemo(
    () => [...trades].sort((a, b) => a.trade_date.localeCompare(b.trade_date) || a.created_at.localeCompare(b.created_at)),
    [trades],
  );
  const [i, setI] = useState(0);
  const t = ordered[Math.min(i, ordered.length - 1)];
  const go = useCallback((d: number) => setI((x) => Math.max(0, Math.min(ordered.length - 1, x + d))), [ordered.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight" || e.key === "j") go(1);
      else if (e.key === "ArrowLeft" || e.key === "k") go(-1);
      else if (e.key === "Escape") onClose();
      else if (e.key.toLowerCase() === "e" && t) onEdit(t);
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [go, onClose, onEdit, t]);

  if (!t) return null;
  const runNet = ordered.slice(0, i + 1).reduce((s, x) => s + x.net_pl, 0);

  return createPortal(
    <div data-testid="review-mode" className="fixed inset-0 z-[60] flex h-dvh flex-col bg-[#05070C] text-white">
      <div className="flex items-center justify-between gap-4 border-b border-white/10 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3 font-mono text-xs uppercase tracking-widest text-white/60">
          <span className="text-sky-400">Review</span>
          <span data-testid="review-position">{i + 1} / {ordered.length}</span>
          <span className="hidden sm:inline">· running net <b className={runNet >= 0 ? "text-emerald-400" : "text-red-400"}>{fmtSignedMoney(runNet)}</b></span>
        </div>
        <div className="flex items-center gap-2">
          <span className="hidden font-mono text-[10px] text-white/40 md:inline">← → move · E edit · Esc close</span>
          <button data-testid="review-edit-button" onClick={() => onEdit(t)} className="flex items-center gap-1.5 rounded-md border border-white/15 px-2.5 py-1.5 text-xs transition-colors duration-150 hover:bg-white/10">
            <Pencil className="size-3.5" /> Edit
          </button>
          <button data-testid="review-close-button" aria-label="Close review" onClick={onClose} className="rounded-md border border-white/15 p-1.5 transition-colors duration-150 hover:bg-white/10">
            <X className="size-4" />
          </button>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-rows-[1fr_auto] lg:grid-cols-[1fr_380px] lg:grid-rows-1">
        <div className="relative min-h-0 p-3 sm:p-6">
          <AnimatePresence mode="wait">
            <motion.div key={t.id} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.2 }} className="h-full">
              <Chart trade={t} />
            </motion.div>
          </AnimatePresence>
          <button
            data-testid="review-prev-button"
            aria-label="Previous trade"
            disabled={i === 0}
            onClick={() => go(-1)}
            className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full border border-white/15 bg-black/50 p-2.5 backdrop-blur transition-opacity duration-150 hover:bg-white/10 disabled:opacity-20"
          >
            <ChevronLeft className="size-5" />
          </button>
          <button
            data-testid="review-next-button"
            aria-label="Next trade"
            disabled={i === ordered.length - 1}
            onClick={() => go(1)}
            className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full border border-white/15 bg-black/50 p-2.5 backdrop-blur transition-opacity duration-150 hover:bg-white/10 disabled:opacity-20"
          >
            <ChevronRight className="size-5" />
          </button>
        </div>

        <aside className="max-h-[42vh] overflow-y-auto border-t border-white/10 p-5 lg:max-h-none lg:border-l lg:border-t-0">
          <p className="font-mono text-xs text-white/50">{new Date(t.trade_date + "T12:00:00").toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", year: "numeric" })}</p>
          <h2 data-testid="review-ticker" className="mt-1 flex items-center gap-2 font-heading text-3xl font-bold">
            {t.ticker}
            <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-white/70">{t.side}</span>
            {t.wash_sale_flag && (
              <span className="flex items-center gap-1 rounded bg-amber-400/15 px-1.5 py-0.5 font-mono text-[10px] uppercase text-amber-300">
                <AlertTriangle className="size-3" /> wash
              </span>
            )}
          </h2>
          <p data-testid="review-net" className={cn("mt-3 font-mono text-4xl font-bold tabular-nums", t.net_pl > 0 ? "text-emerald-400" : t.net_pl < 0 ? "text-red-400" : "")}>
            {fmtSignedMoney(t.net_pl)}
          </p>
          <p className="font-mono text-sm text-white/60">{fmtPct(t.return_pct)} return</p>

          <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3 font-mono text-sm tabular-nums">
            {[
              ["Entry", fmtPrice(t.entry_price)],
              ["Exit", t.exit_price === null ? "—" : fmtPrice(t.exit_price)],
              ["Shares", fmtInt(t.shares)],
              ["Fees", fmtMoney(t.fees)],
              ["Gross P/L", fmtSignedMoney(t.gross_pl)],
              ["Realized", fmtSignedMoney(t.realized_gain_loss)],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-[10px] uppercase tracking-widest text-white/40">{k}</dt>
                <dd className={cn("mt-0.5", k === "Gross P/L" && tone(t.gross_pl))}>{v}</dd>
              </div>
            ))}
          </dl>

          {(t.setup_type || t.tags.length > 0) && (
            <div className="mt-5 flex flex-wrap gap-1.5">
              {t.setup_type && <span className="rounded-full bg-sky-400/15 px-2.5 py-1 text-xs text-sky-300">{t.setup_type}</span>}
              {t.tags.map((tag) => (
                <span key={tag} className="rounded-full border border-white/15 px-2.5 py-1 text-xs text-white/70">{tag}</span>
              ))}
            </div>
          )}

          <div className="mt-5">
            <p className="text-[10px] uppercase tracking-widest text-white/40">Notes</p>
            <p data-testid="review-notes" className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-white/85">{t.notes || "No notes for this trade."}</p>
          </div>
        </aside>
      </div>
    </div>,
    document.body,
  );
}
