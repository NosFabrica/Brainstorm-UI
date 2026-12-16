/**
 * Who runs the AI in this chat, said where it's used.
 *
 * Two things can run an AI for a person: they can, in a tab, or their Brainstorm Assistant can, at
 * Brainstorm while they're away. Three facts tell them apart: whose AI key pays, who signs, and
 * whether it needs this tab open. Here the answer is always the person, so the line says it in
 * view, and a press spells each fact out for whoever wants it (components/WhoDoesWhat, the rows
 * shown again where a key is given to the Assistant).
 */
import type { MouseEvent } from "react";
import { Info } from "lucide-react";
import { Link } from "wouter";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { WhoDoesWhat } from "@/components/WhoDoesWhat";
import { HOUSE_RUNNER } from "@/lib/houseModel";
import { AI_MODEL_SETTINGS_PATH } from "@/lib/openRouterOAuth";

/**
 * `provider`: whose key it thinks with, by its provider's name. None until one is connected.
 * `keyless`: the model runs on the person's own computer and takes no key, so none is named.
 * `house`: it thinks with Brainstorm AI (lib/houseModel), named by `provider`: no key, the person's plan pays.
 * `onManage`: the person is leaving for where their keys are kept, so whatever holds this can step aside.
 */
export function WhoRuns({
  provider,
  keyless,
  house,
  onManage,
}: {
  provider?: string;
  keyless?: boolean;
  house?: boolean;
  onManage?: (e: MouseEvent) => void;
}) {
  const key = `${provider ?? "AI model"} key`;
  const local = keyless && provider;
  const thinker = house ? `${provider}, by ${HOUSE_RUNNER}` : local ? `${provider}, on this computer` : `your ${key}`;
  const pays = house
    ? `Your plan: ${provider} counts against the AI it includes. ${HOUSE_RUNNER} sees what you send it`
    : local
      ? `No one: ${provider} runs on this computer`
      : `Your ${key}`;
  return (
    <Popover>
      <PopoverTrigger
        // No wider than its words: in the drawer's header a button would stretch, and its focus ring with it.
        className="inline-flex items-center gap-1 self-start text-left text-xs text-slate-500 hover:text-brand-link dark:text-slate-400"
        data-testid="assistant-who-runs"
      >
        Runs in this tab · {thinker} · you sign
        <Info className="h-3.5 w-3.5 shrink-0" aria-hidden />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72" data-testid="assistant-who-does-what">
        <p className="pb-2 text-xs font-medium text-slate-500 dark:text-slate-400">Who runs this</p>
        <WhoDoesWhat runner="you" pays={pays} prefix="assistant" />
        {/* The key that pays is kept in one place, a press away: to change it, add one or take it back. */}
        <Link
          href={AI_MODEL_SETTINGS_PATH}
          onClick={onManage}
          className="mt-3 block border-t border-border pt-2 text-xs text-brand-link hover:underline"
          data-testid="assistant-who-manage"
        >
          {house ? "Use a model of your own" : "Manage your AI model keys"}
        </Link>
      </PopoverContent>
    </Popover>
  );
}
