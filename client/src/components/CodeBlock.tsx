import { useCopied } from "@/hooks/useCopied";
import { Check, Copy } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A monospace code/prompt block with a copy-to-clipboard button (with a brief
 * "Copied", or "Couldn't copy", state). Shared by the Developers page and the
 * "Set up with your AI agent" card in Settings.
 */
export function CodeBlock({ code, testId }: { code: string; testId: string }) {
  const { copied, failed, copy } = useCopied(1800);

  return (
    // The code and its button sit side by side: code wider than the block scrolls in its own
    // column and stops at the button, instead of running underneath it (a phone's width).
    <div className="group/code flex items-start overflow-hidden rounded-xl border border-slate-200 bg-slate-50 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <pre
        className="min-w-0 flex-1 overflow-x-auto p-4 pr-2 text-[13px] leading-relaxed"
        data-testid={`code-${testId}`}
      >
        {/* One line (an address, a command) wraps to be read whole; code of several lines keeps its shape and scrolls. */}
        <code
          className={cn(
            "font-mono text-slate-800 dark:text-slate-200",
            code.includes("\n") ? "whitespace-pre" : "whitespace-pre-wrap break-words",
          )}
        >
          {code}
        </code>
      </pre>
      <button
        type="button"
        onClick={() => void copy(code)}
        className="m-2.5 inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 shadow-sm transition-colors hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
        data-testid={`button-copy-${testId}`}
        aria-label="Copy code"
      >
        {copied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
        {copied ? "Copied" : failed ? "Couldn't copy" : "Copy"}
      </button>
    </div>
  );
}
