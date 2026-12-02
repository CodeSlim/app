import { cn } from "@/lib/utils";

/** Small accessible toggle switch. */
export function Switch({ checked, onChange, label, testId }: { checked: boolean; onChange: (v: boolean) => void; label: string; testId: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      data-testid={testId}
      onClick={() => onChange(!checked)}
      className={cn("relative h-5 w-9 rounded-full transition-colors duration-150", checked ? "bg-primary" : "bg-input")}
    >
      <span className={cn("absolute top-0.5 size-4 rounded-full bg-background shadow transition-[left] duration-150", checked ? "left-[18px]" : "left-0.5")} />
    </button>
  );
}
