import { useState } from "react";
import { ArrowRight, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Metric, NumField, Panel } from "@/components/calc-ui";
import { Button } from "@/components/ui/button";
import { fmtInt, fmtMoney, num, sizeShares } from "@/lib/calc";

export default function ShareSizer({ onApply }: { onApply: (shares: number, price: string) => void }) {
  const [capital, setCapital] = useState("");
  const [price, setPrice] = useState("");
  const s = sizeShares(num(capital), num(price));

  return (
    <Panel
      title="Share Sizing"
      kicker="05 · How many can I buy?"
      delay={0.2}
      testId="share-sizer-panel"
      action={
        <button
          data-testid="sizer-clear-button"
          onClick={() => {
            setCapital("");
            setPrice("");
          }}
          className="flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium text-muted-foreground transition-[border-color,color] duration-150 hover:border-primary hover:text-foreground"
        >
          <RotateCcw className="size-3" /> Clear
        </button>
      }
    >
      <p className="mb-4 text-sm text-muted-foreground">
        “I have <span className="font-mono text-foreground">{fmtMoney(num(capital))}</span>. How many shares can I buy?”
      </p>
      <div className="grid grid-cols-2 gap-4">
        <NumField id="sizer-capital" label="Capital" prefix="$" value={capital} onChange={setCapital} />
        <NumField id="sizer-price" label="Share Price" prefix="$" value={price} onChange={setPrice} />
      </div>
      <div className="mt-4 grid grid-cols-2 gap-4">
        <Metric big label="Shares" value={fmtInt(s.shares)} testId="sizer-shares-output" valueClass="text-primary" sub={`cost ${fmtMoney(s.cost)}`} />
        <Metric big label="Remaining Cash" value={fmtMoney(s.remaining)} testId="sizer-remaining-cash-output" />
      </div>
      <Button
        data-testid="sizer-apply-button"
        variant="outline"
        className="mt-4 w-full transition-[background-color,border-color] duration-150"
        disabled={s.shares === 0}
        onClick={() => {
          onApply(s.shares, price);
          toast.success(`Applied ${fmtInt(s.shares)} shares @ $${price} to trade inputs`);
        }}
      >
        Apply to projection <ArrowRight className="size-4" />
      </Button>
    </Panel>
  );
}
