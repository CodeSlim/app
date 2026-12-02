import { useState } from "react";
import { Navigate } from "react-router-dom";
import { Show, useUser } from "@clerk/react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileSpreadsheet, FileText, FileUp, PlayCircle, Plus } from "lucide-react";
import { toast } from "sonner";
import Header from "@/components/Header";
import CalendarHeatmap from "@/components/ledger/CalendarHeatmap";
import RecapCard from "@/components/ledger/RecapCard";
import ReviewMode from "@/components/ledger/ReviewMode";
import StatsGrid from "@/components/ledger/StatsGrid";
import OpenPositions from "@/components/ledger/OpenPositions";
import PnlChart from "@/components/ledger/PnlChart";
import PerformancePanel from "@/components/ledger/PerformancePanel";
import ImportDialog from "@/components/ledger/ImportDialog";
import SheetSyncCard from "@/components/ledger/SheetSyncCard";
import LedgerFiltersBar from "@/components/ledger/LedgerFiltersBar";
import TradeTable from "@/components/ledger/TradeTable";
import TradeDialog from "@/components/ledger/TradeDialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Toaster } from "@/components/ui/sonner";
import { apiDelete, apiDownload, apiGet } from "@/lib/api";
import { clearPrefill, EMPTY_FILTERS, filterQuery, readPrefill } from "@/lib/ledger";
import type { LedgerFilters, LedgerMeta, LedgerStats, Trade, TradeDraft } from "@/lib/ledger";
import { useThemeMode } from "@/lib/theme";
import { useAuthAvailable } from "@/components/auth/auth-available";

function LedgerBody() {
  const qc = useQueryClient();
  const { user } = useUser();
  const [filters, setFilters] = useState<LedgerFilters>(EMPTY_FILTERS);
  const [draft] = useState<TradeDraft | null>(() => readPrefill());
  const [dialog, setDialog] = useState<{ open: boolean; editing: Trade | null; draft: TradeDraft | null }>(() => ({
    open: draft !== null,
    editing: null,
    draft,
  }));
  const [toDelete, setToDelete] = useState<Trade | null>(null);
  const [exporting, setExporting] = useState<"csv" | "xlsx" | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const qs = filterQuery(filters);

  const trades = useQuery({
    queryKey: ["ledger", "trades", qs],
    queryFn: () => apiGet<Trade[]>(`/trades${filterQuery(filters, { status: "closed" })}`),
    placeholderData: keepPreviousData,
  });
  const openTrades = useQuery({
    queryKey: ["ledger", "open"],
    queryFn: () => apiGet<Trade[]>("/trades?status=open"),
  });
  const stats = useQuery({
    queryKey: ["ledger", "stats", qs],
    queryFn: () => apiGet<LedgerStats>(`/trades/stats${qs}`),
    placeholderData: keepPreviousData,
  });
  const meta = useQuery({ queryKey: ["ledger", "meta"], queryFn: () => apiGet<LedgerMeta>("/trades/meta") });

  const del = useMutation({
    mutationFn: (id: string) => apiDelete<void>(`/trades/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["ledger"] });
      toast.success("Trade deleted");
      setToDelete(null);
    },
    onError: () => toast.error("Could not delete the trade"),
  });

  const exportFile = async (format: "csv" | "xlsx") => {
    setExporting(format);
    try {
      await apiDownload(`/trades/export${filterQuery(filters, { format })}`, `trade-ledger.${format}`);
    } catch {
      toast.error("Export failed — please try again");
    } finally {
      setExporting(null);
    }
  };

  const loadFailed = trades.isError || stats.isError;

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] font-semibold uppercase tracking-widest text-primary">Trade Ledger</p>
          <h2 className="mt-1 font-heading text-3xl font-bold tracking-tight sm:text-4xl">
            {user?.firstName ? `${user.firstName}'s performance` : "Your performance"}
          </h2>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            data-testid="review-mode-button"
            variant="outline"
            disabled={!trades.data?.length || loadFailed}
            onClick={() => setReviewing(true)}
          >
            <PlayCircle className="size-4" /> Review
          </Button>
          <Button data-testid="import-csv-button" variant="outline" onClick={() => setImportOpen(true)}>
            <FileUp className="size-4" /> Import CSV
          </Button>
          <Button data-testid="export-csv-button" variant="outline" onClick={() => exportFile("csv")} disabled={exporting !== null}>
            <FileText className="size-4" /> {exporting === "csv" ? "Exporting…" : "CSV"}
          </Button>
          <Button data-testid="export-xlsx-button" variant="outline" onClick={() => exportFile("xlsx")} disabled={exporting !== null}>
            <FileSpreadsheet className="size-4" /> {exporting === "xlsx" ? "Exporting…" : "Excel"}
          </Button>
          <Button data-testid="add-trade-button" onClick={() => setDialog({ open: true, editing: null, draft: null })}>
            <Plus className="size-4" /> Log trade
          </Button>
        </div>
      </div>

      <SheetSyncCard />
      <RecapCard today={stats.data?.today} />

      <LedgerFiltersBar filters={filters} onChange={setFilters} meta={meta.data} today={stats.data?.today} />

      {loadFailed && (
        <p data-testid="ledger-load-error" className="rounded-lg border border-loss/40 bg-loss-soft px-4 py-3 text-sm text-loss">
          Couldn't load your ledger. Check your connection and try again.
        </p>
      )}

      <StatsGrid stats={loadFailed ? undefined : stats.data} />
      <OpenPositions
        trades={openTrades.isError ? [] : openTrades.data ?? []}
        stats={loadFailed ? undefined : stats.data}
        onEdit={(t) => setDialog({ open: true, editing: t, draft: null })}
        onDelete={setToDelete}
      />
      <PnlChart stats={loadFailed ? undefined : stats.data} />
      <PerformancePanel stats={loadFailed ? undefined : stats.data} />
      <CalendarHeatmap
        stats={loadFailed ? undefined : stats.data}
        onPickDay={(day) => setFilters((f) => ({ ...f, date_from: day, date_to: day }))}
      />
      {reviewing && (
        <ReviewMode
          trades={trades.data ?? []}
          onClose={() => setReviewing(false)}
          onEdit={(t) => {
            setReviewing(false);
            setDialog({ open: true, editing: t, draft: null });
          }}
        />
      )}
      <ImportDialog open={importOpen} onOpenChange={setImportOpen} />
      <TradeTable
        trades={loadFailed ? [] : trades.data ?? []}
        loading={trades.isPending}
        onEdit={(t) => setDialog({ open: true, editing: t, draft: null })}
        onDelete={setToDelete}
      />

      <TradeDialog
        open={dialog.open}
        editing={dialog.editing}
        draft={dialog.draft}
        meta={meta.data}
        today={stats.data?.today}
        onOpenChange={(open) => {
          if (!open) clearPrefill();
          setDialog((d) => ({ ...d, open }));
        }}
      />

      <Dialog open={toDelete !== null} onOpenChange={(o) => !o && setToDelete(null)}>
        <DialogContent data-testid="delete-trade-dialog">
          <DialogHeader>
            <DialogTitle>Delete this trade?</DialogTitle>
            <DialogDescription>
              {toDelete && `${toDelete.ticker} on ${toDelete.trade_date} will be removed from your ledger. This can't be undone.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" data-testid="delete-cancel-button" onClick={() => setToDelete(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              data-testid="delete-confirm-button"
              disabled={del.isPending}
              onClick={() => toDelete && del.mutate(toDelete.id)}
            >
              {del.isPending ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
}

export default function Ledger() {
  const { mode, setMode, resolved } = useThemeMode();
  const authAvailable = useAuthAvailable();
  return (
    <div className="min-h-screen">
      <Header mode={mode} resolved={resolved} onMode={setMode} />
      {authAvailable ? (
        <>
          <Show when="signed-in">
            <LedgerBody />
          </Show>
          <Show when="signed-out">
            <Navigate to="/sign-in" replace />
          </Show>
        </>
      ) : (
        <p data-testid="ledger-offline" className="mx-auto mt-16 max-w-md px-4 text-center text-muted-foreground">
          The ledger needs a connection to load your saved trades. The calculator still works offline.
        </p>
      )}
      <Toaster richColors />
    </div>
  );
}
