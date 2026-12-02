import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, Mail, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ledger/Switch";
import { ApiError, apiGet, apiPost, apiPut } from "@/lib/api";
import type { RecapPreview, RecapStatus } from "@/lib/ledger";

const KEY = ["ledger", "recap"];
const detail = (e: unknown, fallback: string) =>
  e instanceof ApiError && e.body && typeof (e.body as { detail?: unknown }).detail === "string" ? (e.body as { detail: string }).detail : fallback;

/** Daily recap email controls — journal owner only. */
export default function RecapCard({ today }: { today?: string }) {
  const qc = useQueryClient();
  const [preview, setPreview] = useState<RecapPreview | null>(null);
  const [toOpen, setToOpen] = useState(false);
  const [to, setTo] = useState("");
  const status = useQuery({ queryKey: KEY, queryFn: () => apiGet<RecapStatus>("/recap") });
  const set = (s: RecapStatus) => qc.setQueryData(KEY, s);

  const update = useMutation({
    mutationFn: (body: { enabled?: boolean; to_email?: string }) => apiPut<RecapStatus>("/recap", body),
    onSuccess: (s) => {
      set(s);
      setToOpen(false);
    },
    onError: (e) => toast.error(detail(e, "Could not save")),
  });
  const loadPreview = useMutation({
    mutationFn: () => apiGet<RecapPreview>(`/recap/preview${today ? `?date=${today}` : ""}`),
    onSuccess: setPreview,
    onError: (e) => toast.info(detail(e, "No trades logged today yet")),
  });
  const sendNow = useMutation({
    mutationFn: () => apiPost<RecapStatus>(`/recap/send-now${today ? `?date=${today}` : ""}`),
    onSuccess: (s) => {
      set(s);
      if (s.last_result?.startsWith("Sent")) toast.success(s.last_result);
      else toast.error(s.last_result ?? "Could not send");
      setPreview(null);
    },
    onError: (e) => toast.error(detail(e, "Could not send")),
  });

  const s = status.data;
  if (!s || !s.is_owner || !s.available) return null;

  return (
    <section data-testid="recap-card" className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-card p-4">
      <div className="flex items-start gap-3">
        <div className="grid size-10 place-items-center rounded-lg bg-primary/15 text-primary">
          <Mail className="size-5" />
        </div>
        <div>
          <p className="font-heading font-semibold">
            Daily recap email{" "}
            <span data-testid="recap-state" className={s.enabled ? "text-profit" : "text-muted-foreground"}>· {s.enabled ? "On" : "Off"}</span>
          </p>
          <p className="text-xs text-muted-foreground" data-testid="recap-detail">
            {s.schedule} to <span className="font-mono">{s.to_email ?? "—"}</span> · skipped on days with no trades
          </p>
          {s.last_result && <p data-testid="recap-last-result" className="mt-1 text-xs text-muted-foreground">Last: {s.last_result}</p>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Switch testId="recap-enabled-switch" checked={s.enabled} onChange={(v) => update.mutate({ enabled: v })} label="Recap on" />
        <Button size="sm" variant="outline" data-testid="recap-preview-button" disabled={loadPreview.isPending} onClick={() => loadPreview.mutate()}>
          <Eye className="size-3.5" /> Preview today
        </Button>
        <Button size="sm" variant="ghost" data-testid="recap-change-to-button" onClick={() => { setTo(s.to_email ?? ""); setToOpen(true); }}>
          Change recipient
        </Button>
      </div>

      <Dialog open={preview !== null} onOpenChange={(o) => !o && setPreview(null)}>
        <DialogContent data-testid="recap-preview-dialog" className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle className="font-heading">{preview?.subject}</DialogTitle>
            <DialogDescription>This is what arrives at {s.to_email} at 8 PM Eastern.</DialogDescription>
          </DialogHeader>
          {preview && (
            <iframe
              title="Recap preview"
              data-testid="recap-preview-frame"
              sandbox=""
              srcDoc={`<body style="margin:12px;background:#fff">${preview.html}</body>`}
              className="h-[55vh] w-full rounded-lg border bg-white"
            />
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPreview(null)} data-testid="recap-preview-close-button">Close</Button>
            <Button data-testid="recap-send-now-button" disabled={sendNow.isPending} onClick={() => sendNow.mutate()}>
              <Send className="size-3.5" /> {sendNow.isPending ? "Sending…" : "Send it now"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={toOpen} onOpenChange={setToOpen}>
        <DialogContent data-testid="recap-to-dialog">
          <DialogHeader>
            <DialogTitle>Recap recipient</DialogTitle>
            <DialogDescription>The daily recap is sent from your connected Gmail to this address.</DialogDescription>
          </DialogHeader>
          <Input data-testid="recap-to-input" type="email" value={to} onChange={(e) => setTo(e.target.value)} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setToOpen(false)} data-testid="recap-to-cancel-button">Cancel</Button>
            <Button data-testid="recap-to-save-button" disabled={!to.includes("@") || update.isPending} onClick={() => update.mutate({ to_email: to.trim() })}>
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
