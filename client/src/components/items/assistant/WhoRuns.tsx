/**
 * Who runs the AI in this chat, said where it's used.
 *
 * Two things can run an AI for a person: they can, in a tab, or their Brainstorm Assistant can, at
 * Brainstorm while they're away. Three facts tell them apart: whose AI key pays, who signs, and
 * whether it needs this tab open. Here the answer is always the person, so the line says it in
 * view, and a press spells each fact out for whoever wants it.
 */
import type { MouseEvent } from "react";
import { Info, MonitorSmartphone, PenLine, Wallet } from "lucide-react";
import { Link } from "wouter";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { AI_MODEL_SETTINGS_PATH } from "@/lib/openRouterOAuth";

/**
 * `provider`: whose key it thinks with, by its provider's name. None until one is connected.
 * `onManage`: the person is leaving for where their keys are kept, so whatever holds this can step aside.
 */
export function WhoRuns({ provider, onManage }: { provider?: string; onManage?: (e: MouseEvent) => void }) {
  const key = `${provider ?? "AI model"} key`;
  const rows = [
    { id: "assistant-who-pays", label: "Pays", says: `Your ${key}`, Icon: Wallet },
    { id: "assistant-who-signs", label: "Signs", says: "You, when you press Publish", Icon: PenLine },
    { id: "assistant-where-runs", label: "Runs", says: "In this tab, while it's open", Icon: MonitorSmartphone },
  ];
  return (
    <Popover>
      <PopoverTrigger
        // No wider than its words: in the drawer's header a button would stretch, and its focus ring with it.
        className="inline-flex items-center gap-1 self-start text-left text-xs text-slate-500 hover:text-brand-link dark:text-slate-400"
        data-testid="assistant-who-runs"
      >
        Runs in this tab · your {key} · you sign
        <Info className="h-3.5 w-3.5 shrink-0" aria-hidden />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72" data-testid="assistant-who-does-what">
        <p className="pb-2 text-xs font-medium text-slate-500 dark:text-slate-400">Who runs this</p>
        <dl className="space-y-2 text-sm">
          {rows.map(({ id, label, says, Icon }) => (
            <div key={id} className="flex items-start gap-2" data-testid={id}>
              <Icon className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden />
              <dt className="w-12 shrink-0 text-slate-500 dark:text-slate-400">{label}</dt>
              <dd className="min-w-0 text-slate-800 dark:text-slate-100">{says}</dd>
            </div>
          ))}
        </dl>
        {/* The key that pays is kept in one place, a press away: to change it, add one or take it back. */}
        <Link
          href={AI_MODEL_SETTINGS_PATH}
          onClick={onManage}
          className="mt-3 block border-t border-border pt-2 text-xs text-brand-link hover:underline"
          data-testid="assistant-who-manage"
        >
          Manage your AI model keys
        </Link>
      </PopoverContent>
    </Popover>
  );
}
