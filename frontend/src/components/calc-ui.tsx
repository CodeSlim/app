import type { ReactNode } from "react";
import { motion } from "motion/react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export function Panel({
  title,
  kicker,
  action,
  children,
  className,
  delay = 0,
  testId,
}: {
  title: string;
  kicker?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  delay?: number;
  testId?: string;
}) {
  return (
    <motion.section
      data-testid={testId}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay, ease: "easeOut" }}
      className={cn("rounded-xl border bg-card p-5 sm:p-6 shadow-sm", className)}
    >
      <header className="mb-5 flex items-start justify-between gap-3">
        <div>
          {kicker && (
            <p className="mb-1 font-mono text-[11px] font-semibold uppercase tracking-widest text-primary">{kicker}</p>
          )}
          <h2 className="font-heading text-xl font-semibold tracking-tight">{title}</h2>
        </div>
        {action}
      </header>
      {children}
    </motion.section>
  );
}

export function NumField({
  id,
  label,
  value,
  onChange,
  prefix,
  suffix,
  step = "0.01",
  hint,
  placeholder,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  prefix?: string;
  suffix?: string;
  step?: string;
  hint?: string;
  placeholder?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
        {label}
      </Label>
      <div className="relative">
        {prefix && (
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm text-muted-foreground">
            {prefix}
          </span>
        )}
        <Input
          id={id}
          data-testid={`${id}-input`}
          type="number"
          inputMode="decimal"
          min="0"
          step={step}
          placeholder={placeholder ?? (step === "1" ? "0" : "0.00")}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={cn(
            "h-11 bg-metric font-mono text-base tabular-nums transition-[border-color,box-shadow] duration-150 focus-visible:border-primary",
            prefix && "pl-7",
            suffix && "pr-10",
          )}
        />
        {suffix && (
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-sm text-muted-foreground">
            {suffix}
          </span>
        )}
      </div>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function Metric({
  label,
  value,
  sub,
  className,
  valueClass,
  testId,
  big,
}: {
  label: string;
  value: string;
  sub?: ReactNode;
  className?: string;
  valueClass?: string;
  testId: string;
  big?: boolean;
}) {
  return (
    <div className={cn("rounded-lg border bg-metric p-4 transition-colors duration-150 hover:border-input", className)}>
      <p className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">{label}</p>
      <motion.p
        key={value}
        initial={{ opacity: 0.35, y: 3 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        data-testid={testId}
        className={cn(
          "mt-1.5 font-mono font-semibold tabular-nums tracking-tight",
          big ? "text-3xl sm:text-4xl" : "text-xl sm:text-2xl",
          valueClass,
        )}
      >
        {value}
      </motion.p>
      {sub && <div className="mt-1 font-mono text-xs tabular-nums text-muted-foreground">{sub}</div>}
    </div>
  );
}
