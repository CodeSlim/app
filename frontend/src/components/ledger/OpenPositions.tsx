import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, LogOut, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { NumField, Panel } from "@/components/calc-ui";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ApiError, apiPatch, apiPost } from "@/lib/api";
import { fmtInt, fmtMoney, fmtPct, fmtPrice, fmtSignedMoney, num, tone } from "@/lib/calc";
import type { CloseRequest, CloseResult, LedgerStats, Trade } from "@/lib/ledger";
import { cn } from "@/lib/utils";

const lbl = "text-[11px] font-semibold uppercase tracking-widest text-muted-foreground";

/** Inline "current price" editor: Enter or blur saves. */
function PriceCell({ t }: { t: Trade }) {
  const qc = useQueryClient();
  const [v, setV] = useState(t.current_price === null ? "" : String(t.current_price));
  const save = useMutation({
    mutationFn: (p: number) => apiPatch<Trade>(`/trades/${t.id}/price`, { current_price: p }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["ledger"] }),
    onError: () => toast.error("Could not update the price"),
  });
  const commit = () => {
    if (v.trim() === "" || num(v) === t.current_price) return;
    save.mutate(num(v));
  };
  return (
    <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
      <div className="relative w-28">
        <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">$</span>
        <Input
          data-testid={`open-price-input-${t.id}`}
          type="number"
          step="0.01"
          min="0"
          placeholder="0.00"
          value={v}
          onChange={(e) => setV(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
          className={cn("h-8 pl-5 text-right font-mono text-[13px]", t.current_price === null && "border-warn/60")}
        />
      </div>
      {save.isSuccess && !save.isPending && <Check className="size-3.5 text-profit" />}
    </div>
  );
}

function CloseDialog({ trade, today, onClose }: { trade: Trade; today?: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [shares, setShares] = useState(String(trade.shares));
  const [price, setPrice] = useState(trade.current_price === null ? "" : String(trade.current_price));
  const [date, setDate] = useState(today ?? new Date().toISOString().slice(0, 10));
  const [fees, setFees] = useState("");
  const q = num(shares);
  const p = num(price);
  const dir = trade.side === "long" ? 1 : -1;
  const entryFeePart = trade.fees * (trade.shares ? Math.min(q, trade.shares) / trade.shares : 0);
  const net = (p - trade.entry_price) * q * dir - entryFeePart - num(fees);
  const valid = q > 0 && q <= trade.shares + 1e-9 && price.trim() !== "" && /^\d{4}-\d{2}-\d{2}$/.test(date);

  const close = useMutation({
    mutationFn: (body: CloseRequest) => apiPost<CloseResult>(`/trades/${trade.id}/close`, body),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["ledger"] });
      toast.success(`${trade.ticker}: ${fmtInt(r.closed.shares)} sh closed — realized ${fmtSignedMoney(r.closed.net_pl)}`, {
        description: r.remaining ? `${fmtInt(r.remaining.shares)} shares still open.` : "Position fully closed.",
      });
      if (r.closed.wash_sale_flag) toast.warning(`Possible wash sale on ${trade.ticker}`, { description: "Open the closed trade to apply an adjustment." });
      onClose();
    },
    onError: (e) =>
      toast.error(e instanceof ApiError && e.body && typeof (e.body as { detail?: unknown }).detail === "string" ? (e.body as { detail: string }).detail : "Could not close the position"),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent data-testid="close-position-dialog">
        <DialogHeader>
          <DialogTitle className="font-heading">Close {trade.ticker}</DialogTitle>
          <DialogDescription>
            {fmtInt(trade.shares)} sh {trade.side} @ {fmtPrice(trade.entry_price)}. Close all or part — the closed part becomes realized P/L.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <NumField id="close-shares" label="Shares to close" step="1" value={shares} onChange={setShares} />
            <div className="flex gap-1">
              {[0.25, 0.5, 1].map((fr) => (
                <button
                  key={fr}
                  data-testid={`close-fraction-${fr * 100}`}
                  onClick={() => setShares(String(Math.max(1, Math.round(trade.shares * fr))))}
                  className="rounded border px-1.5 py-0.5 text-[10px] text-muted-foreground transition-colors duration-150 hover:border-primary hover:text-foreground"
                >
                  {fr === 1 ? "All" : `${fr * 100}%`}
                </button>
              ))}
            </div>
          </div>
          <NumField id="close-price" label="Exit Price" prefix="$" value={price} onChange={setPrice} />
          <div className="space-y-1.5">
            <Label htmlFor="close-date" className={lbl}>Close Date</Label>
            <Input id="close-date" data-testid="close-date-input" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-11 bg-metric font-mono" />
          </div>
          <NumField id="close-fees" label="Closing Fees" prefix="$" value={fees} onChange={setFees} />
        </div>
        <p data-testid="close-net-preview" className="rounded-lg bg-metric px-3 py-2 font-mono text-sm">
          Realized net: <b className={tone(net)}>{fmtSignedMoney(net)}</b>
          {q < trade.shares - 1e-9 && q > 0 && <span className="text-muted-foreground"> · {fmtInt(trade.shares - q)} sh stay open</span>}
        </p>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} data-testid="close-cancel-button">Cancel</Button>
          <Button
            data-testid="close-confirm-button"
            disabled={!valid || close.isPending}
            onClick={() => close.mutate({ shares: q, exit_price: p, close_date: date, fees: num(fees) })}
          >
            {close.isPending ? "Closing…" : q >= trade.shares - 1e-9 ? "Close position" : "Close partial"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function OpenPositions({
  trades,
  stats,
  onEdit,
  onDelete,
}: {
  trades: Trade[];
  stats?: LedgerStats;
  onEdit: (t: Trade) => void;
  onDelete: (t: Trade) => void;
}) {
  const [closing, setClosing] = useState<Trade | null>(null);
  const unpriced = trades.filter((t) => t.current_price === null).length;

  return (
    <Panel
      title="Open Positions"
      kicker={`${trades.length} open · not in realized stats`}
      testId="open-positions-panel"
      action={
        stats && trades.length > 0 ? (
          <div className="text-right font-mono tabular-nums">
            <p className="text-[10px] uppercase tracking-widest text-muted-foreground">Unrealized P/L</p>
            <p data-testid="open-unrealized-total" className={cn("text-lg font-semibold", tone(stats.total_unrealized_pl))}>{fmtSignedMoney(stats.total_unrealized_pl)}</p>
          </div>
        ) : undefined
      }
    >
      {unpriced > 0 && (
        <p data-testid="open-unpriced-note" className="mb-3 rounded-md bg-warn/10 px-3 py-2 text-xs text-warn">
          {unpriced} position{unpriced > 1 ? "s have" : " has"} no current price — type one to see unrealized P/L.
        </p>
      )}
      <div className="rounded-lg border">
        <Table data-testid="open-positions-table" className="font-mono text-[13px] tabular-nums">
          <TableHeader>
            <TableRow className="text-[10px] uppercase tracking-widest">
              <TableHead>Opened</TableHead>
              <TableHead>Ticker</TableHead>
              <TableHead className="text-right">Shares</TableHead>
              <TableHead className="text-right">Entry</TableHead>
              <TableHead className="text-right">Cost Basis</TableHead>
              <TableHead className="text-right">Current Price</TableHead>
              <TableHead className="text-right">Mkt Value</TableHead>
              <TableHead className="text-right">Unrealized</TableHead>
              <TableHead className="text-right"> </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {trades.length === 0 && (
              <TableRow>
                <TableCell colSpan={9} className="py-8 text-center font-sans text-muted-foreground" data-testid="open-positions-empty">
                  No open positions. Log a trade as “Open position” to track it here.
                </TableCell>
              </TableRow>
            )}
            {trades.map((t) => (
              <TableRow key={t.id} data-testid={`open-row-${t.id}`}>
                <TableCell className="whitespace-nowrap">{t.opened_date ?? t.trade_date}</TableCell>
                <TableCell>
                  <span className="font-semibold">{t.ticker}</span>
                  {t.side === "short" && <span className="ml-1 rounded bg-muted px-1 text-[10px] uppercase">short</span>}
                  {t.setup_type && <span className="ml-2 font-sans text-xs text-muted-foreground">{t.setup_type}</span>}
                </TableCell>
                <TableCell className="text-right">{fmtInt(t.shares)}</TableCell>
                <TableCell className="text-right">{fmtPrice(t.entry_price)}</TableCell>
                <TableCell className="text-right text-muted-foreground">{fmtMoney(t.entry_price * t.shares)}</TableCell>
                <TableCell className="text-right"><PriceCell key={`${t.id}-${t.current_price}`} t={t} /></TableCell>
                <TableCell className="text-right">{t.market_value === null ? "—" : fmtMoney(t.market_value)}</TableCell>
                <TableCell className={cn("text-right font-semibold", t.unrealized_pl === null ? "text-muted-foreground" : tone(t.unrealized_pl))}>
                  <div data-testid={`open-unrealized-${t.id}`}>{t.unrealized_pl === null ? "—" : fmtSignedMoney(t.unrealized_pl)}</div>
                  {t.unrealized_pct !== null && <div className="text-[10px] font-normal">{fmtPct(t.unrealized_pct)}</div>}
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-1">
                    <Button size="xs" data-testid={`open-close-${t.id}`} onClick={() => setClosing(t)}>
                      <LogOut className="size-3" /> Close
                    </Button>
                    <button data-testid={`open-edit-${t.id}`} aria-label="Edit position" onClick={() => onEdit(t)} className="rounded p-1.5 text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-foreground">
                      <Pencil className="size-3.5" />
                    </button>
                    <button data-testid={`open-delete-${t.id}`} aria-label="Delete position" onClick={() => onDelete(t)} className="rounded p-1.5 text-muted-foreground transition-colors duration-150 hover:bg-loss-soft hover:text-loss">
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {closing && <CloseDialog trade={closing} today={stats?.today} onClose={() => setClosing(null)} />}
    </Panel>
  );
}
