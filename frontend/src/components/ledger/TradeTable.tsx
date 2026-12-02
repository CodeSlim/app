import { AlertTriangle, Camera, Pencil, Trash2 } from "lucide-react";
import { Panel } from "@/components/calc-ui";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmtInt, fmtMoney, fmtPct, fmtPrice, fmtSignedMoney, tone } from "@/lib/calc";
import type { Trade } from "@/lib/ledger";
import { cn } from "@/lib/utils";

export default function TradeTable({
  trades,
  loading,
  onEdit,
  onDelete,
}: {
  trades: Trade[];
  loading: boolean;
  onEdit: (t: Trade) => void;
  onDelete: (t: Trade) => void;
}) {
  return (
    <Panel title="Trades" kicker={`${trades.length} record${trades.length === 1 ? "" : "s"}`} testId="trade-table-panel">
      <div className="rounded-lg border">
        <Table data-testid="trade-table" className="font-mono text-[13px] tabular-nums">
          <TableHeader>
            <TableRow className="text-[10px] uppercase tracking-widest">
              <TableHead>Date</TableHead>
              <TableHead>Ticker</TableHead>
              <TableHead className="text-right">Entry</TableHead>
              <TableHead className="text-right">Exit</TableHead>
              <TableHead className="text-right">Shares</TableHead>
              <TableHead className="text-right">Gross P/L</TableHead>
              <TableHead className="text-right">Fees</TableHead>
              <TableHead className="text-right">Net P/L</TableHead>
              <TableHead className="text-right">Realized</TableHead>
              <TableHead className="text-right">Wash Adj.</TableHead>
              <TableHead>Setup / Tags</TableHead>
              <TableHead>Notes</TableHead>
              <TableHead className="text-right"> </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {trades.length === 0 && (
              <TableRow>
                <TableCell colSpan={13} className="py-10 text-center font-sans text-muted-foreground" data-testid="trade-table-empty">
                  {loading ? "Loading trades…" : "No trades yet. Log one here or from the calculator."}
                </TableCell>
              </TableRow>
            )}
            {trades.map((t) => (
              <TableRow
                key={t.id}
                data-testid={`trade-row-${t.id}`}
                onClick={() => onEdit(t)}
                className="cursor-pointer transition-colors duration-150"
              >
                <TableCell className="whitespace-nowrap">{t.trade_date}</TableCell>
                <TableCell>
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold" data-testid="trade-row-ticker">{t.ticker}</span>
                    {t.has_screenshot && (
                      <span title="Has chart screenshot" data-testid="trade-row-screenshot-icon">
                        <Camera className="size-3.5 text-primary" />
                      </span>
                    )}
                    {t.side === "short" && <span className="rounded bg-muted px-1 text-[10px] uppercase">short</span>}
                    {t.wash_sale_flag && (
                      <span
                        data-testid="trade-row-wash-flag"
                        title={`Possible wash sale — same ticker traded on ${t.wash_sale_related.join(", ")}`}
                        className="flex items-center gap-0.5 rounded bg-warn/15 px-1 text-[10px] font-semibold uppercase text-warn"
                      >
                        <AlertTriangle className="size-3" /> wash
                      </span>
                    )}
                  </div>
                </TableCell>
                <TableCell className="text-right">{fmtPrice(t.entry_price)}</TableCell>
                <TableCell className="text-right">{t.exit_price === null ? "—" : fmtPrice(t.exit_price)}</TableCell>
                <TableCell className="text-right">{fmtInt(t.shares)}</TableCell>
                <TableCell className={cn("text-right", tone(t.gross_pl))}>{fmtSignedMoney(t.gross_pl)}</TableCell>
                <TableCell className="text-right text-muted-foreground">{fmtMoney(t.fees)}</TableCell>
                <TableCell className={cn("text-right font-semibold", tone(t.net_pl))}>
                  <div data-testid="trade-row-net">{fmtSignedMoney(t.net_pl)}</div>
                  <div className="text-[10px] font-normal">{fmtPct(t.return_pct)}</div>
                </TableCell>
                <TableCell className={cn("text-right", tone(t.realized_gain_loss))}>{fmtSignedMoney(t.realized_gain_loss)}</TableCell>
                <TableCell className="text-right">{t.wash_sale_adjustment ? fmtMoney(t.wash_sale_adjustment) : "—"}</TableCell>
                <TableCell className="max-w-48 font-sans">
                  {t.setup_type && <div className="text-xs font-medium">{t.setup_type}</div>}
                  <div className="mt-0.5 flex flex-wrap gap-1">
                    {t.tags.map((tag) => (
                      <span key={tag} className="rounded-full border px-1.5 text-[10px] text-muted-foreground">{tag}</span>
                    ))}
                  </div>
                </TableCell>
                <TableCell className="max-w-56 truncate font-sans text-xs text-muted-foreground" title={t.notes}>
                  {t.notes || "—"}
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                    <button
                      data-testid={`trade-edit-${t.id}`}
                      aria-label="Edit trade"
                      onClick={() => onEdit(t)}
                      className="rounded p-1.5 text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-foreground"
                    >
                      <Pencil className="size-3.5" />
                    </button>
                    <button
                      data-testid={`trade-delete-${t.id}`}
                      aria-label="Delete trade"
                      onClick={() => onDelete(t)}
                      className="rounded p-1.5 text-muted-foreground transition-colors duration-150 hover:bg-loss-soft hover:text-loss"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </Panel>
  );
}
