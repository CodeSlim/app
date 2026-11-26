import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, RefreshCw, Sheet } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ApiError, apiGet, apiPost, apiPut } from "@/lib/api";
import type { SheetSyncStatus } from "@/lib/ledger";

const KEY = ["ledger", "sheet-sync"];
const errText = (e: unknown, fallback: string) =>
  e instanceof ApiError && e.body && typeof (e.body as { detail?: unknown }).detail === "string"
    ? (e.body as { detail: string }).detail
    : fallback;

/** Google Sheets journal sync — only visible to the journal owner. */
export default function SheetSyncCard() {
  const qc = useQueryClient();
  const [ownerOpen, setOwnerOpen] = useState(false);
  const [email, setEmail] = useState("");
  const status = useQuery({
    queryKey: KEY,
    queryFn: () => apiGet<SheetSyncStatus>("/sheet-sync"),
    refetchInterval: (q) => (q.state.data?.enabled ? 15_000 : false),
  });
  const onDone = (s: SheetSyncStatus) => qc.setQueryData(KEY, s);
  const enable = useMutation({
    mutationFn: (recreate: boolean) => apiPost<SheetSyncStatus>(`/sheet-sync/enable${recreate ? "?recreate=true" : ""}`),
    onSuccess: (s) => {
      onDone(s);
      if (s.last_error) toast.error(s.last_error);
      else toast.success("Google Sheet journal is on", { description: `${s.synced_rows} trades copied.` });
    },
    onError: (e) => toast.error(errText(e, "Could not turn on sheet sync")),
  });
  const disable = useMutation({ mutationFn: () => apiPost<SheetSyncStatus>("/sheet-sync/disable"), onSuccess: onDone });
  const syncNow = useMutation({
    mutationFn: () => apiPost<SheetSyncStatus>("/sheet-sync/sync-now"),
    onSuccess: (s) => {
      onDone(s);
      if (s.last_error) toast.error(s.last_error);
      else toast.success(`Synced ${s.synced_rows} trades`);
    },
    onError: (e) => toast.error(errText(e, "Sync failed")),
  });
  const changeOwner = useMutation({
    mutationFn: (em: string) => apiPut<SheetSyncStatus>("/sheet-sync/owner", { email: em }),
    onSuccess: (s) => {
      onDone(s);
      setOwnerOpen(false);
      toast.success(s.is_owner ? "Journal owner updated" : "Journal handed over", {
        description: s.is_owner ? undefined : "That account can turn on sheet sync after signing in.",
      });
    },
    onError: (e) => toast.error(errText(e, "Could not change the owner")),
  });

  const s = status.data;
  if (!s || !s.available || !s.is_owner) return null;
  const busy = enable.isPending || syncNow.isPending || disable.isPending;

  return (
    <section data-testid="sheet-sync-card" className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-card p-4">
      <div className="flex items-start gap-3">
        <div className="grid size-10 place-items-center rounded-lg bg-profit-soft text-profit">
          <Sheet className="size-5" />
        </div>
        <div>
          <p className="font-heading font-semibold">
            Google Sheet journal{" "}
            <span data-testid="sheet-sync-state" className={s.enabled ? "text-profit" : "text-muted-foreground"}>
              · {s.enabled ? "On" : "Off"}
            </span>
          </p>
          <p className="text-xs text-muted-foreground" data-testid="sheet-sync-detail">
            {s.enabled
              ? s.last_synced_at
                ? `${s.synced_rows} trades · synced ${formatDistanceToNow(new Date(s.last_synced_at), { addSuffix: true })}`
                : "Waiting for first sync"
              : "Copy every trade to 'Projection Pro Trade Journal' in your Google Drive."}
            {" · "}owner <span data-testid="sheet-sync-owner" className="font-mono">{s.owner_email ?? "you"}</span>
          </p>
          {s.last_error && <p data-testid="sheet-sync-error" className="mt-1 text-xs text-loss">{s.last_error}</p>}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {s.spreadsheet_url && (
          <a
            href={s.spreadsheet_url}
            target="_blank"
            rel="noreferrer"
            data-testid="sheet-open-link"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors duration-150 hover:border-primary hover:text-primary"
          >
            Open sheet <ExternalLink className="size-3.5" />
          </a>
        )}
        {s.enabled ? (
          <>
            <Button size="sm" variant="outline" data-testid="sheet-sync-now-button" disabled={busy} onClick={() => syncNow.mutate()}>
              <RefreshCw className={syncNow.isPending ? "size-3.5 animate-spin" : "size-3.5"} /> Sync now
            </Button>
            <Button size="sm" variant="ghost" data-testid="sheet-sync-disable-button" disabled={busy} onClick={() => disable.mutate()}>
              Turn off
            </Button>
          </>
        ) : (
          <Button size="sm" data-testid="sheet-sync-enable-button" disabled={busy} onClick={() => enable.mutate(false)}>
            {enable.isPending ? "Setting up…" : s.spreadsheet_url ? "Turn on" : "Create sheet & turn on"}
          </Button>
        )}
        {s.last_error && s.spreadsheet_url && (
          <Button size="sm" variant="outline" data-testid="sheet-recreate-button" disabled={busy} onClick={() => enable.mutate(true)}>
            Create new sheet
          </Button>
        )}
        <Button size="sm" variant="ghost" data-testid="sheet-change-owner-button" onClick={() => { setEmail(s.owner_email ?? ""); setOwnerOpen(true); }}>
          Change account
        </Button>
      </div>

      <Dialog open={ownerOpen} onOpenChange={setOwnerOpen}>
        <DialogContent data-testid="sheet-owner-dialog">
          <DialogHeader>
            <DialogTitle>Change the journal account</DialogTitle>
            <DialogDescription>
              Only trades from the ledger login with this email are copied to the Google Sheet. If you switch to a different
              email, sync turns off and that account gets a fresh sheet when it turns sync on.
            </DialogDescription>
          </DialogHeader>
          <Input data-testid="sheet-owner-email-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          <DialogFooter>
            <Button variant="outline" onClick={() => setOwnerOpen(false)} data-testid="sheet-owner-cancel-button">Cancel</Button>
            <Button
              data-testid="sheet-owner-save-button"
              disabled={!email.includes("@") || changeOwner.isPending}
              onClick={() => changeOwner.mutate(email.trim())}
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
