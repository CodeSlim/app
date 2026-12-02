import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Plus } from "lucide-react";
import { toast } from "sonner";
import { NumField } from "@/components/calc-ui";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, apiDelete, apiPost, apiPut, apiUpload } from "@/lib/api";
import ScreenshotField from "@/components/ledger/ScreenshotField";
import type { ShotChange } from "@/components/ledger/ScreenshotField";
import { fmtMoney, fmtPct, fmtSignedMoney, num, tone } from "@/lib/calc";
import type { LedgerMeta, Side, Trade, TradeDraft, TradeIn, TradeStatus } from "@/lib/ledger";
import { cn } from "@/lib/utils";

interface Form {
  status: TradeStatus;
  trade_date: string;
  ticker: string;
  side: Side;
  entry_price: string;
  exit_price: string;
  current_price: string;
  opened_date: string | null;
  shares: string;
  fees: string;
  override: boolean;
  realized_override: string;
  wash_sale_adjustment: string;
  setup_type: string;
  tags: string[];
  notes: string;
}

const lbl = "text-[11px] font-semibold uppercase tracking-widest text-muted-foreground";

const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

function initForm(editing: Trade | null, draft: TradeDraft | null, today: string): Form {
  if (editing)
    return {
      status: editing.status,
      trade_date: editing.trade_date,
      ticker: editing.ticker,
      side: editing.side,
      entry_price: String(editing.entry_price),
      exit_price: editing.exit_price === null ? "" : String(editing.exit_price),
      current_price: editing.current_price === null ? "" : String(editing.current_price),
      opened_date: editing.opened_date,
      shares: String(editing.shares),
      fees: String(editing.fees),
      override: editing.realized_override !== null,
      realized_override: editing.realized_override !== null ? String(editing.realized_override) : "",
      wash_sale_adjustment: editing.wash_sale_adjustment ? String(editing.wash_sale_adjustment) : "",
      setup_type: editing.setup_type,
      tags: editing.tags,
      notes: editing.notes,
    };
  return {
    status: draft?.status ?? "closed",
    trade_date: today,
    ticker: "",
    side: "long",
    entry_price: draft?.entry_price ?? "",
    exit_price: draft?.exit_price ?? "",
    current_price: draft?.status === "open" ? draft.entry_price : "",
    opened_date: null,
    shares: draft?.shares ?? "",
    fees: draft?.fees ?? "",
    override: false,
    realized_override: "",
    wash_sale_adjustment: "",
    setup_type: "",
    tags: [],
    notes: "",
  };
}

function TradeForm({
  editing,
  draft,
  meta,
  today,
  onDone,
}: {
  editing: Trade | null;
  draft: TradeDraft | null;
  meta?: LedgerMeta;
  today: string;
  onDone: () => void;
}) {
  const qc = useQueryClient();
  const [f, setF] = useState<Form>(() => initForm(editing, draft, today));
  const [newTag, setNewTag] = useState("");
  const [shot, setShot] = useState<ShotChange>({ file: null, remove: false });
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((p) => ({ ...p, [k]: v }));

  const entry = num(f.entry_price);
  const isOpen = f.status === "open";
  const exit = num(f.exit_price);
  const cur = f.current_price.trim() === "" ? null : num(f.current_price);
  const shares = num(f.shares);
  const fees = num(f.fees);
  const dir = f.side === "long" ? 1 : -1;
  const gross = (exit - entry) * shares * dir;
  const net = gross - fees;
  const cost = entry * shares;
  const unreal = cur === null ? null : (cur - entry) * shares * dir;
  const realized = f.override && f.realized_override !== "" ? num(f.realized_override) : net;
  const wash = num(f.wash_sale_adjustment);
  const valid =
    /^\d{4}-\d{2}-\d{2}$/.test(f.trade_date) && f.ticker.trim() !== "" && entry > 0 && shares > 0 &&
    (isOpen || (f.exit_price.trim() !== "" && exit >= 0));

  const save = useMutation({
    mutationFn: async (body: TradeIn) => {
      let t = editing ? await apiPut<Trade>(`/trades/${editing.id}`, body) : await apiPost<Trade>("/trades", body);
      try {
        if (shot.file) {
          const form = new FormData();
          form.append("file", shot.file);
          t = await apiUpload<Trade>("PUT", `/trades/${t.id}/screenshot`, form);
        } else if (shot.remove) {
          t = await apiDelete<Trade>(`/trades/${t.id}/screenshot`);
        }
      } catch {
        toast.error("Trade saved, but the screenshot didn't upload — try again from the trade");
      }
      return t;
    },
    onSuccess: (t) => {
      qc.invalidateQueries({ queryKey: ["ledger"] });
      toast.success(
        editing ? "Trade updated" : t.status === "open" ? `${t.ticker} opened — ${t.shares.toLocaleString()} sh` : `${t.ticker} logged — ${fmtSignedMoney(t.net_pl)}`,
      );
      if (t.wash_sale_flag && !t.wash_sale_adjustment)
        toast.warning(`Possible wash sale on ${t.ticker}`, {
          description: `Same ticker traded within 30 days (${t.wash_sale_related.join(", ")}). Open the trade to apply an adjustment.`,
          duration: 9000,
        });
      onDone();
    },
    onError: (e) => toast.error(e instanceof ApiError && e.status === 422 ? "Please check the trade fields" : "Could not save the trade"),
  });

  const submit = () =>
    save.mutate({
      trade_date: f.trade_date,
      ticker: f.ticker.trim().toUpperCase(),
      side: f.side,
      status: f.status,
      entry_price: entry,
      exit_price: isOpen ? null : exit,
      current_price: isOpen ? cur : null,
      opened_date: f.opened_date,
      shares,
      fees,
      realized_override: !isOpen && f.override && f.realized_override !== "" ? num(f.realized_override) : null,
      wash_sale_adjustment: isOpen ? 0 : wash,
      setup_type: f.setup_type.trim(),
      tags: f.tags,
      notes: f.notes,
    });

  const toggleTag = (t: string) => set("tags", f.tags.includes(t) ? f.tags.filter((x) => x !== t) : [...f.tags, t]);
  const addTag = () => {
    const t = newTag.trim();
    if (t && !f.tags.includes(t)) set("tags", [...f.tags, t]);
    setNewTag("");
  };
  const tagOptions = [...new Set([...(meta?.tags ?? []), ...f.tags])];

  return (
    <>
      <div className="grid max-h-[65vh] gap-4 overflow-y-auto pr-1">
        {draft && !editing && (
          <p data-testid="trade-prefill-note" className="rounded-md bg-primary/10 px-3 py-2 text-xs text-primary">
            Prefilled from your ProjectionPro calculation as an OPEN position — add the ticker. Switch to Closed if you've already sold.
          </p>
        )}
        <div className="flex rounded-md border bg-metric p-1" role="radiogroup" aria-label="Trade status">
          {(["open", "closed"] as const).map((s) => (
            <button
              key={s}
              role="radio"
              aria-checked={f.status === s}
              data-testid={`trade-status-${s}`}
              onClick={() => set("status", s)}
              className={cn(
                "flex-1 rounded py-2 text-xs font-semibold uppercase tracking-wider transition-[background-color,color] duration-150",
                f.status === s ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {s === "open" ? "Open position" : "Closed trade"}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="space-y-1.5">
            <Label htmlFor="trade-date" className={lbl}>{isOpen ? "Entry Date" : "Trade Date"}</Label>
            <Input id="trade-date" data-testid="trade-date-input" type="date" value={f.trade_date} onChange={(e) => set("trade_date", e.target.value)} className="h-11 bg-metric font-mono" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="trade-ticker" className={lbl}>Ticker</Label>
            <Input
              id="trade-ticker"
              data-testid="trade-ticker-input"
              list="trade-ticker-options"
              placeholder="AAPL"
              value={f.ticker}
              onChange={(e) => set("ticker", e.target.value.toUpperCase())}
              className="h-11 bg-metric font-mono uppercase"
              autoFocus
            />
            <datalist id="trade-ticker-options">
              {meta?.tickers.map((t) => <option key={t} value={t} />)}
            </datalist>
          </div>
          <div className="col-span-2 space-y-1.5">
            <Label className={lbl}>Side</Label>
            <div className="flex h-11 rounded-md border bg-metric p-1" role="radiogroup">
              {(["long", "short"] as const).map((s) => (
                <button
                  key={s}
                  role="radio"
                  aria-checked={f.side === s}
                  data-testid={`trade-side-${s}`}
                  onClick={() => set("side", s)}
                  className={cn(
                    "flex-1 rounded text-xs font-semibold uppercase tracking-wider transition-[background-color,color] duration-150",
                    f.side === s ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <NumField id="trade-entry" label="Entry Price" prefix="$" value={f.entry_price} onChange={(v) => set("entry_price", v)} />
          {isOpen ? (
            <NumField id="trade-current" label="Current Price" prefix="$" value={f.current_price} onChange={(v) => set("current_price", v)} />
          ) : (
            <NumField id="trade-exit" label="Exit Price" prefix="$" value={f.exit_price} onChange={(v) => set("exit_price", v)} />
          )}
          <NumField id="trade-shares" label="Shares" step="1" value={f.shares} onChange={(v) => set("shares", v)} />
          <NumField id="trade-fees" label={isOpen ? "Entry Fees" : "Fees / Comm."} prefix="$" value={f.fees} onChange={(v) => set("fees", v)} />
        </div>

        {isOpen ? (
          <div data-testid="trade-live-summary" className="grid grid-cols-3 gap-3 rounded-lg border border-primary/30 bg-metric p-3 font-mono text-sm tabular-nums">
            <div>
              <p className={lbl}>Cost Basis</p>
              <p className="mt-1 font-semibold">{fmtMoney(cost)}</p>
            </div>
            <div>
              <p className={lbl}>Unrealized P/L</p>
              <p data-testid="trade-unrealized-preview" className={cn("mt-1 font-semibold", unreal === null ? "text-muted-foreground" : tone(unreal))}>
                {unreal === null ? "add current price" : fmtSignedMoney(unreal)}
              </p>
            </div>
            <div>
              <p className={lbl}>Unrealized %</p>
              <p className={cn("mt-1 font-semibold", unreal === null ? "text-muted-foreground" : tone(unreal))}>
                {unreal === null || cost <= 0 ? "—" : fmtPct((unreal / cost) * 100)}
              </p>
            </div>
            <p className="col-span-3 font-sans text-xs text-muted-foreground">
              Open positions don't count toward realized P/L, win rate or setup stats until closed. Use “Close” in Open Positions to sell all or part.
            </p>
          </div>
        ) : (
        <>
        <div data-testid="trade-live-summary" className="grid grid-cols-3 gap-3 rounded-lg border bg-metric p-3 font-mono text-sm tabular-nums">
          <div>
            <p className={lbl}>Gross P/L</p>
            <p data-testid="trade-gross-preview" className={cn("mt-1 font-semibold", tone(gross))}>{fmtSignedMoney(gross)}</p>
          </div>
          <div>
            <p className={lbl}>Net P/L</p>
            <p data-testid="trade-net-preview" className={cn("mt-1 font-semibold", tone(net))}>{fmtSignedMoney(net)}</p>
          </div>
          <div>
            <p className={lbl}>Return</p>
            <p data-testid="trade-return-preview" className={cn("mt-1 font-semibold", tone(net))}>{fmtPct(cost > 0 ? (net / cost) * 100 : 0)}</p>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="trade-realized" className={lbl}>Realized Gain/Loss</Label>
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Checkbox data-testid="trade-realized-override-toggle" checked={f.override} onCheckedChange={(c: boolean) => set("override", c)} />
                Override
              </label>
            </div>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm text-muted-foreground">$</span>
              <Input
                id="trade-realized"
                data-testid="trade-realized-input"
                type="number"
                step="0.01"
                disabled={!f.override}
                placeholder={net.toFixed(2)}
                value={f.override ? f.realized_override : net.toFixed(2)}
                onChange={(e) => set("realized_override", e.target.value)}
                className="h-11 bg-metric pl-7 font-mono"
              />
            </div>
            <p className="text-xs text-muted-foreground">{f.override ? "Matches your broker statement." : "Auto from Net P/L."}</p>
          </div>
          <div className="space-y-1.5">
            <NumField
              id="trade-wash"
              label="Wash Sale Adjustment"
              prefix="$"
              value={f.wash_sale_adjustment}
              onChange={(v) => set("wash_sale_adjustment", v)}
              hint={`Disallowed loss. Adjusted realized: ${fmtSignedMoney(realized + wash)}`}
            />
          </div>
        </div>

        {editing?.wash_sale_flag && (
          <div data-testid="trade-wash-warning" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2.5 text-sm">
            <p className="flex items-start gap-2 text-warn">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>
                Possible wash sale: {editing.ticker} was also traded on {editing.wash_sale_related.join(", ")} (within 30 days of this loss).
              </span>
            </p>
            <Button
              size="sm"
              variant="outline"
              data-testid="trade-wash-apply-button"
              onClick={() => set("wash_sale_adjustment", String(editing.wash_sale_suggested))}
            >
              Apply {fmtMoney(editing.wash_sale_suggested)}
            </Button>
          </div>
        )}
        </>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="trade-setup" className={lbl}>Setup Type</Label>
          <Input
            id="trade-setup"
            data-testid="trade-setup-input"
            list="trade-setup-options"
            placeholder="Pick one or type your own"
            value={f.setup_type}
            onChange={(e) => set("setup_type", e.target.value)}
            className="h-11 bg-metric"
          />
          <datalist id="trade-setup-options">
            {meta?.setup_types.map((s) => <option key={s} value={s} />)}
          </datalist>
        </div>

        <div className="space-y-1.5">
          <Label className={lbl}>Tags</Label>
          <div className="flex flex-wrap gap-1.5" data-testid="trade-tags">
            {tagOptions.map((t) => (
              <button
                key={t}
                data-testid={`trade-tag-${t.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                aria-pressed={f.tags.includes(t)}
                onClick={() => toggleTag(t)}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-xs transition-[background-color,border-color,color] duration-150",
                  f.tags.includes(t) ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:border-primary hover:text-foreground",
                )}
              >
                {t}
              </button>
            ))}
            <div className="flex items-center gap-1">
              <Input
                data-testid="trade-new-tag-input"
                placeholder="New tag"
                value={newTag}
                onChange={(e) => setNewTag(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addTag();
                  }
                }}
                className="h-7 w-28 text-xs"
              />
              <button data-testid="trade-add-tag-button" aria-label="Add tag" onClick={addTag} className="rounded-full border p-1 text-muted-foreground hover:text-foreground">
                <Plus className="size-3.5" />
              </button>
            </div>
          </div>
        </div>

        <ScreenshotField tradeId={editing?.id ?? null} hasExisting={Boolean(editing?.has_screenshot)} value={shot} onChange={setShot} />

        <div className="space-y-1.5">
          <Label htmlFor="trade-notes" className={lbl}>Trade Notes</Label>
          <Textarea
            id="trade-notes"
            data-testid="trade-notes-input"
            placeholder="Why you took it, how you managed it, what to repeat or avoid…"
            value={f.notes}
            onChange={(e) => set("notes", e.target.value)}
            className="min-h-24 bg-metric"
          />
        </div>
      </div>
      <DialogFooter>
        <Button variant="outline" data-testid="trade-cancel-button" onClick={onDone}>Cancel</Button>
        <Button data-testid="trade-save-button" disabled={!valid || save.isPending} onClick={submit}>
          {save.isPending ? "Saving…" : editing ? "Save changes" : "Log trade"}
        </Button>
      </DialogFooter>
    </>
  );
}

export default function TradeDialog({
  open,
  editing,
  draft,
  meta,
  today,
  onOpenChange,
}: {
  open: boolean;
  editing: Trade | null;
  draft: TradeDraft | null;
  meta?: LedgerMeta;
  today?: string;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="trade-dialog" className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="font-heading">{editing ? `Edit ${editing.ticker} trade` : "Log a trade"}</DialogTitle>
          <DialogDescription>Gross and net P/L are calculated for you. Realized defaults to net P/L.</DialogDescription>
        </DialogHeader>
        {open && (
          <TradeForm
            key={editing?.id ?? "new"}
            editing={editing}
            draft={draft}
            meta={meta}
            today={today ?? localToday()}
            onDone={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
