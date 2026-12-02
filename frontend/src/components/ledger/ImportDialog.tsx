import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FileUp, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ApiError, apiPost, apiUpload } from "@/lib/api";
import { fmtInt, fmtMoney, fmtPrice, fmtSignedMoney, tone } from "@/lib/calc";
import type { ImportMapping, ImportPreview, ImportResult, TradeIn } from "@/lib/ledger";
import { cn } from "@/lib/utils";

const FORMAT_LABEL: Record<ImportPreview["format"], string> = {
  webull: "Webull",
  schwab: "Schwab",
  thinkorswim: "thinkorswim",
  generic: "Custom CSV",
};
const NONE = "__none__";
const lbl = "text-[11px] font-semibold uppercase tracking-widest text-muted-foreground";
const mapKey = (headers: string[]) => `import-map:${headers.join("|")}`;

const FIELDS: Record<ImportMapping["kind"], { key: keyof ImportMapping; label: string; required: boolean }[]> = {
  fills: [
    { key: "date", label: "Date / time", required: true },
    { key: "symbol", label: "Ticker", required: true },
    { key: "side", label: "Buy / Sell", required: false },
    { key: "qty", label: "Quantity", required: true },
    { key: "price", label: "Price", required: true },
    { key: "fees", label: "Fees", required: false },
  ],
  trades: [
    { key: "date", label: "Date", required: true },
    { key: "symbol", label: "Ticker", required: true },
    { key: "entry", label: "Entry price", required: true },
    { key: "exit", label: "Exit price", required: true },
    { key: "shares", label: "Shares", required: true },
    { key: "fees", label: "Fees", required: false },
    { key: "side", label: "Long / Short", required: false },
  ],
};

const net = (t: TradeIn) => (t.exit_price === null ? 0 : (t.exit_price - t.entry_price) * t.shares * (t.side === "long" ? 1 : -1) - t.fees);

function loadMapping(headers: string[]): ImportMapping | null {
  try {
    const raw = localStorage.getItem(mapKey(headers));
    return raw ? (JSON.parse(raw) as ImportMapping) : null;
  } catch {
    return null;
  }
}

export default function ImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [mapping, setMapping] = useState<ImportMapping | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [setup, setSetup] = useState("");
  const [drag, setDrag] = useState(false);

  const reset = () => {
    setFile(null);
    setPreview(null);
    setMapping(null);
    setSelected(new Set());
    setSetup("");
  };

  const parse = useMutation({
    mutationFn: async ({ f, m }: { f: File; m: ImportMapping | null }): Promise<{ p: ImportPreview; m: ImportMapping | null }> => {
      const send = (mm: ImportMapping | null) => {
        const form = new FormData();
        form.append("file", f);
        if (mm) form.append("mapping", JSON.stringify(mm));
        return apiUpload<ImportPreview>("POST", "/trades/import/preview", form);
      };
      const p = await send(m);
      if (p.needs_mapping && !m) {
        const remembered = loadMapping(p.headers);
        if (remembered) return { p: await send(remembered), m: remembered };
      }
      return { p, m };
    },
    onSuccess: ({ p, m }) => {
      if (p.needs_mapping) setMapping(p.guess ?? { kind: "fills", date: "", symbol: "" });
      else if (m) setMapping(m);
      if (m && !p.needs_mapping) {
        try {
          localStorage.setItem(mapKey(p.headers), JSON.stringify(m));
        } catch {
          /* ignore */
        }
      }
      setPreview(p);
      setSelected(new Set(p.trades.flatMap((t, i) => (t.duplicate ? [] : [i]))));
    },
    onError: (e) => toast.error(e instanceof ApiError && e.status === 413 ? "File is too large (5 MB max)" : "Could not read that file"),
  });

  const commit = useMutation({
    mutationFn: (trades: TradeIn[]) => apiPost<ImportResult>("/trades/import/commit", { trades }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["ledger"] });
      toast.success(`Imported ${r.inserted} trade${r.inserted === 1 ? "" : "s"}`, {
        description: r.duplicates_skipped ? `${r.duplicates_skipped} already in your ledger were skipped.` : undefined,
      });
      reset();
      onOpenChange(false);
    },
    onError: () => toast.error("Import failed — please try again"),
  });

  const pick = (f: File | undefined) => {
    if (!f) return;
    setFile(f);
    setPreview(null);
    setMapping(null);
    parse.mutate({ f, m: null });
  };

  const showMapping = preview?.needs_mapping || (preview?.format === "generic" && mapping);
  const mappingValid = mapping && FIELDS[mapping.kind].every((fd) => !fd.required || Boolean(mapping[fd.key]));
  const trades = preview?.needs_mapping ? [] : preview?.trades ?? [];
  const chosen = trades.filter((_, i) => selected.has(i));
  const totalNet = chosen.reduce((s, t) => s + net(t), 0);

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) reset();
        onOpenChange(o);
      }}
    >
      <DialogContent data-testid="import-dialog" className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="font-heading">Import broker CSV</DialogTitle>
          <DialogDescription>
            Webull, Schwab and thinkorswim files are recognised automatically; any other CSV you match once. Separate buys and
            sells are paired into finished trades. Nothing is saved until you click Import.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[65vh] space-y-4 overflow-y-auto pr-1">
          <label
            data-testid="import-dropzone"
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              pick(e.dataTransfer.files?.[0]);
            }}
            className={cn(
              "flex cursor-pointer items-center gap-3 rounded-lg border border-dashed p-4 transition-[border-color,background-color] duration-150 hover:border-primary",
              drag && "border-primary bg-primary/10",
            )}
          >
            <FileUp className="size-6 text-primary" />
            <div className="text-sm">
              <p className="font-medium" data-testid="import-file-name">{file ? file.name : "Choose or drop a .csv file"}</p>
              <p className="text-xs text-muted-foreground">
                {parse.isPending ? "Reading…" : preview ? `Detected: ${FORMAT_LABEL[preview.format]}` : "Up to 5 MB"}
              </p>
            </div>
            <input data-testid="import-file-input" type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
          </label>

          {showMapping && mapping && preview && (
            <section data-testid="import-mapping" className="space-y-3 rounded-lg border p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium">Match your file's columns</p>
                <div className="flex rounded-md border p-0.5" role="radiogroup">
                  {(["fills", "trades"] as const).map((k) => (
                    <button
                      key={k}
                      role="radio"
                      aria-checked={mapping.kind === k}
                      data-testid={`import-kind-${k}`}
                      onClick={() => setMapping({ ...mapping, kind: k })}
                      className={cn(
                        "rounded px-2.5 py-1 text-xs transition-[background-color,color] duration-150",
                        mapping.kind === k ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {k === "fills" ? "Each buy & sell" : "One row per trade"}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                {FIELDS[mapping.kind].map((fd) => (
                  <div key={fd.key} className="space-y-1">
                    <Label className={lbl}>{fd.label}{fd.required ? " *" : ""}</Label>
                    <Select
                      value={(mapping[fd.key] as string | null | undefined) || NONE}
                      onValueChange={(v: string) => setMapping({ ...mapping, [fd.key]: v === NONE ? null : v })}
                    >
                      <SelectTrigger data-testid={`import-map-${fd.key}`} className="w-full">
                        <SelectValue>{(v) => (v === NONE || !v ? "—" : (v as string))}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE}>—</SelectItem>
                        {preview.headers.filter(Boolean).map((h) => (
                          <SelectItem key={h} value={h}>{h}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ))}
              </div>
              <Button
                data-testid="import-apply-mapping-button"
                size="sm"
                disabled={!mappingValid || parse.isPending || !file}
                onClick={() => file && mapping && parse.mutate({ f: file, m: mapping })}
              >
                Preview trades
              </Button>
            </section>
          )}

          {preview && !preview.needs_mapping && (
            <>
              {(preview.open_positions.length > 0 || preview.skipped > 0) && (
                <div data-testid="import-notes" className="space-y-1 rounded-lg bg-warn/10 px-3 py-2 text-xs text-warn">
                  {preview.open_positions.length > 0 && <p>Still open — imported as OPEN positions (not in realized stats): {preview.open_positions.join(" · ")}</p>}
                  {preview.skipped > 0 && <p>{preview.skipped} row(s) skipped (cancelled orders, dividends, options or unreadable rows).</p>}
                </div>
              )}
              <div className="rounded-lg border">
                <Table data-testid="import-preview-table" className="font-mono text-[13px] tabular-nums">
                  <TableHeader>
                    <TableRow className="text-[10px] uppercase tracking-widest">
                      <TableHead className="w-8">
                        <Checkbox
                          data-testid="import-select-all"
                          checked={trades.length > 0 && selected.size === trades.length}
                          onCheckedChange={(c: boolean) => setSelected(c ? new Set(trades.map((_, i) => i)) : new Set())}
                        />
                      </TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>Ticker</TableHead>
                      <TableHead className="text-right">Entry</TableHead>
                      <TableHead className="text-right">Exit</TableHead>
                      <TableHead className="text-right">Shares</TableHead>
                      <TableHead className="text-right">Fees</TableHead>
                      <TableHead className="text-right">Net P/L</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {trades.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={8} className="py-8 text-center font-sans text-muted-foreground" data-testid="import-preview-empty">
                          No finished trades found in this file.
                        </TableCell>
                      </TableRow>
                    )}
                    {trades.map((t, i) => (
                      <TableRow key={i} data-testid={`import-row-${i}`} className={cn(t.duplicate && "opacity-60")}>
                        <TableCell>
                          <Checkbox
                            data-testid={`import-row-check-${i}`}
                            checked={selected.has(i)}
                            onCheckedChange={(c: boolean) =>
                              setSelected((s) => {
                                const n = new Set(s);
                                if (c) n.add(i);
                                else n.delete(i);
                                return n;
                              })
                            }
                          />
                        </TableCell>
                        <TableCell className="whitespace-nowrap">{t.trade_date}</TableCell>
                        <TableCell>
                          <span className="font-semibold">{t.ticker}</span>
                          {t.side === "short" && <span className="ml-1 rounded bg-muted px-1 text-[10px] uppercase">short</span>}
                          {t.duplicate && <span className="ml-1 rounded bg-warn/15 px-1 text-[10px] uppercase text-warn">in ledger</span>}
                        </TableCell>
                        <TableCell className="text-right">{fmtPrice(t.entry_price)}</TableCell>
                        <TableCell className="text-right">{t.exit_price === null ? <span className="rounded bg-primary/15 px-1 text-[10px] font-semibold uppercase text-primary">open</span> : fmtPrice(t.exit_price)}</TableCell>
                        <TableCell className="text-right">{fmtInt(t.shares)}</TableCell>
                        <TableCell className="text-right">{fmtMoney(t.fees)}</TableCell>
                        <TableCell className={cn("text-right font-semibold", tone(net(t)))}>{t.status === "open" ? "—" : fmtSignedMoney(net(t))}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <div className="flex flex-wrap items-end gap-4">
                <div className="space-y-1">
                  <Label htmlFor="import-setup" className={lbl}>Setup type for these (optional)</Label>
                  <Input id="import-setup" data-testid="import-setup-input" value={setup} onChange={(e) => setSetup(e.target.value)} placeholder="e.g. Momentum" className="w-56" />
                </div>
                <p data-testid="import-summary" className="font-mono text-sm">
                  {chosen.length} selected · <span className={tone(totalNet)}>{fmtSignedMoney(totalNet)}</span>
                </p>
              </div>
            </>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" data-testid="import-cancel-button" onClick={() => { reset(); onOpenChange(false); }}>Cancel</Button>
          <Button
            data-testid="import-commit-button"
            disabled={chosen.length === 0 || commit.isPending}
            onClick={() =>
              commit.mutate(
                chosen.map(({ duplicate: _d, ...t }) => ({ ...t, setup_type: setup.trim() || t.setup_type, tags: [...t.tags, "Imported"] })),
              )
            }
          >
            <Upload className="size-4" /> {commit.isPending ? "Importing…" : `Import ${chosen.length} trade${chosen.length === 1 ? "" : "s"}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
