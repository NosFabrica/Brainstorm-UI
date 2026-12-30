/**
 * Who runs the AI in this chat, in one line under its message box.
 *
 * Two things can run an AI for a person: they can, in a tab, or their Brainstorm Assistant can, at
 * Brainstorm while they're away. Three facts tell them apart: whose AI key pays, who signs, and
 * whether it needs this tab open. Here the answer is always the person. The line says the two that
 * must never be guessed, what pays and that only they publish; a press spells out the rest, with
 * the model and where it's changed (components/WhoDoesWhat, the rows shown again where a key is
 * given to the Assistant).
 */
import { useState, type MouseEvent } from "react";
import { Info } from "lucide-react";
import { Link } from "wouter";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { WhoDoesWhat } from "@/components/WhoDoesWhat";
import { AI_MODEL_SETTINGS_PATH } from "@/lib/openRouterOAuth";

/**
 * `provider`: whose key it thinks with, by its provider's name. None until one is connected.
 * `keyless`: the model runs on the person's own computer and takes no key, so none is named.
 * `house`: it thinks with Brainstorm AI (lib/houseModel), named by `provider`: no key, the person's plan pays.
 * `model`: the model that thinks. None until one is connected.
 * `onChange`: another model is asked for. Not offered while one is being chosen.
 * `onManage`: the person is leaving for where their keys are kept, so whatever holds this can step aside.
 */
export function WhoRuns({
  provider,
  keyless,
  house,
  model,
  onChange,
  onManage,
}: {
  provider?: string;
  keyless?: boolean;
  house?: boolean;
  model?: string;
  onChange?: () => void;
  onManage?: (e: MouseEvent) => void;
}) {
  const [open, setOpen] = useState(false);
  const key = `${provider ?? "AI model"} key`;
  const local = keyless && provider;
  const thinker = house ? `${provider} on your plan` : local ? `${provider} on this computer` : `Your ${key}`;
  const pays = house
    ? `Your plan: ${provider} counts against the AI it includes`
    : local
      ? `No one: ${provider} runs on this computer`
      : `Your ${key}`;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        className="mx-auto flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-xs text-slate-500 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40 dark:text-slate-400 dark:hover:text-slate-100"
        data-testid="assistant-who-runs"
      >
        <span>
          <span data-testid={model ? "assistant-key-in-use" : undefined}>{thinker}</span> · You publish
          {/* The narrowest phones keep it to one line. */}
          <span className="narrow:hidden">, never the AI</span>
        </span>
        <Info className="h-3.5 w-3.5 shrink-0" aria-hidden />
      </PopoverTrigger>
      <PopoverContent side="top" className="w-72" data-testid="assistant-who-does-what">
        <p className="pb-2 text-xs font-medium text-slate-500 dark:text-slate-400">Who runs this</p>
        <WhoDoesWhat runner="you" pays={pays} model={model} prefix="assistant" />
        <div className="mt-3 flex flex-col items-start border-t border-border pt-1 text-sm">
          {model && onChange && (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onChange();
              }}
              className="min-h-10 text-brand-link hover:underline"
              data-testid="assistant-change-model"
            >
              Change model
            </button>
          )}
          {/* The key that pays is kept in one place, a press away: to change it, add one or take it back. */}
          <Link
            href={AI_MODEL_SETTINGS_PATH}
            onClick={onManage}
            className="flex min-h-10 items-center text-brand-link hover:underline"
            data-testid="assistant-who-manage"
          >
            {house ? "Use a model of your own" : "Manage your AI model keys"}
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}
