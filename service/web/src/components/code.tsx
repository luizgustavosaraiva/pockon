import { tr, useI18n } from "@/lib/i18n";
// A command or an answer to copy.
import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";

export function Code({ children, copy = true }: { children: string; copy?: boolean }) {
  useI18n();
  const [copied, setCopied] = useState(false);
  return (
    <div className="notch-sm relative min-w-0 bg-raised">
      <pre className={`overflow-x-auto p-3 text-xs leading-relaxed ${copy ? "pr-14" : ""}`}>{children}</pre>
      {copy && (
        <Button
          variant="ghost"
          size="icon"
          className="absolute top-1 right-1 size-9 bg-raised"
          aria-label={copied ? tr("code.copied") : tr("code.copy")}
          onClick={async () => {
            await navigator.clipboard.writeText(children);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
        >
          {copied ? <Check className="text-yellow" /> : <Copy />}
        </Button>
      )}
    </div>
  );
}
