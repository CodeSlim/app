import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ImagePlus, Maximize2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { apiBlob } from "@/lib/api";
import { cn } from "@/lib/utils";

const MAX_BYTES = 8 * 1024 * 1024;
const TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];

export interface ShotChange {
  file: File | null; // new image to upload after save
  remove: boolean; // delete the existing image after save
}

function useObjectUrl(blob: Blob | null | undefined) {
  const url = useMemo(() => (blob ? URL.createObjectURL(blob) : null), [blob]);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);
  return url;
}

/** One chart screenshot per trade: choose, drag in, or paste (Ctrl/Cmd+V). Saved together with the trade. */
export default function ScreenshotField({
  tradeId,
  hasExisting,
  value,
  onChange,
}: {
  tradeId: string | null;
  hasExisting: boolean;
  value: ShotChange;
  onChange: (v: ShotChange) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [zoom, setZoom] = useState(false);
  const existing = useQuery({
    queryKey: ["ledger", "shot", tradeId],
    queryFn: () => apiBlob(`/trades/${tradeId}/screenshot`),
    enabled: Boolean(tradeId && hasExisting),
    staleTime: 5 * 60_000,
  });
  const newUrl = useObjectUrl(value.file);
  const oldUrl = useObjectUrl(value.remove ? null : existing.data);
  const shown = newUrl ?? oldUrl;

  const accept = (f: File | null | undefined) => {
    if (!f) return;
    if (!TYPES.includes(f.type)) return void toast.error("Use a PNG, JPG, WEBP or GIF image");
    if (f.size > MAX_BYTES) return void toast.error("Image must be 8 MB or smaller");
    onChange({ file: f, remove: false });
  };

  // Paste a screenshot straight from the clipboard while the dialog is open.
  const acceptRef = useRef(accept);
  acceptRef.current = accept;
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const item = Array.from(e.clipboardData?.items ?? []).find((i) => i.kind === "file" && i.type.startsWith("image/"));
      if (!item) return;
      e.preventDefault();
      const f = item.getAsFile();
      if (f) acceptRef.current(new File([f], `chart-${Date.now()}.${f.type.split("/")[1] || "png"}`, { type: f.type }));
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, []);

  return (
    <div className="space-y-1.5">
      <p className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">Chart Screenshot</p>
      {shown ? (
        <div data-testid="screenshot-preview" className="group relative overflow-hidden rounded-lg border bg-metric">
          <img src={shown} alt="Trade chart" className="max-h-56 w-full object-contain" />
          <div className="absolute right-2 top-2 flex gap-1.5 opacity-90">
            <button
              type="button"
              data-testid="screenshot-zoom-button"
              onClick={() => setZoom(true)}
              className="rounded-md bg-background/85 p-1.5 backdrop-blur transition-colors duration-150 hover:bg-background"
              aria-label="View full size"
            >
              <Maximize2 className="size-4" />
            </button>
            <button
              type="button"
              data-testid="screenshot-replace-button"
              onClick={() => input.current?.click()}
              className="rounded-md bg-background/85 p-1.5 backdrop-blur transition-colors duration-150 hover:bg-background"
              aria-label="Replace image"
            >
              <ImagePlus className="size-4" />
            </button>
            <button
              type="button"
              data-testid="screenshot-remove-button"
              onClick={() => onChange({ file: null, remove: hasExisting })}
              className="rounded-md bg-background/85 p-1.5 text-loss backdrop-blur transition-colors duration-150 hover:bg-background"
              aria-label="Remove image"
            >
              <Trash2 className="size-4" />
            </button>
          </div>
          {value.file && <span className="absolute bottom-2 left-2 rounded bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-primary-foreground">New · saves with trade</span>}
        </div>
      ) : (
        <button
          type="button"
          data-testid="screenshot-dropzone"
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            accept(e.dataTransfer.files?.[0]);
          }}
          className={cn(
            "flex h-24 w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-sm text-muted-foreground transition-[border-color,background-color] duration-150 hover:border-primary",
            drag && "border-primary bg-primary/10",
          )}
        >
          <ImagePlus className="size-5" />
          {existing.isFetching ? "Loading screenshot…" : "Drop, paste (Ctrl+V) or click to add a chart image"}
        </button>
      )}
      <input
        ref={input}
        data-testid="screenshot-file-input"
        type="file"
        accept={TYPES.join(",")}
        className="hidden"
        onChange={(e) => {
          accept(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <Dialog open={zoom} onOpenChange={setZoom}>
        <DialogContent data-testid="screenshot-lightbox" className="max-w-[95vw] p-2 sm:max-w-6xl">
          <DialogTitle className="sr-only">Chart screenshot</DialogTitle>
          {shown && <img src={shown} alt="Trade chart full size" className="max-h-[85vh] w-full rounded object-contain" />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
