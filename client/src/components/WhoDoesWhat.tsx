/**
 * Who runs an AI for a person, as three facts in three rows.
 *
 * Two things can: they can, in a tab, or their Brainstorm Assistant can, at Brainstorm while
 * they're away. Whose AI key pays, who signs, and whether it needs this tab open tell the two
 * apart. The same rows are drawn wherever one of them is running or is about to be let run, so a
 * person who has read them once reads them everywhere: in the chat that adds to lists, and where
 * a key is given to the Assistant.
 */
import { Cpu, MonitorSmartphone, PenLine, Server, Wallet } from "lucide-react";

/** Who an AI runs as. */
export type Runner = "you" | "assistant";

const SIGNS: Record<Runner, string> = {
  you: "You, when you press Publish",
  assistant: "Your Brainstorm Assistant, never as you",
};
const RUNS: Record<Runner, string> = {
  you: "In this tab, while it's open",
  assistant: "At Brainstorm, even when your devices are off",
};

/**
 * `pays`: the key that is spent, as the place it's drawn would call it.
 * `model`: the model that thinks, where one is chosen and it isn't said beside the rows.
 * `prefix`: what the rows' test ids start with, by where they're drawn.
 */
export function WhoDoesWhat({
  runner,
  pays,
  model,
  prefix,
}: {
  runner: Runner;
  pays: string;
  model?: string;
  prefix: string;
}) {
  const rows = [
    ...(model ? [{ id: `${prefix}-who-model`, label: "Model", says: model, Icon: Cpu }] : []),
    { id: `${prefix}-who-pays`, label: "Pays", says: pays, Icon: Wallet },
    { id: `${prefix}-who-signs`, label: "Signs", says: SIGNS[runner], Icon: PenLine },
    {
      id: `${prefix}-where-runs`,
      label: "Runs",
      says: RUNS[runner],
      Icon: runner === "you" ? MonitorSmartphone : Server,
    },
  ];
  return (
    <dl className="space-y-2 text-sm">
      {rows.map(({ id, label, says, Icon }) => (
        <div key={id} className="flex items-start gap-2 text-left" data-testid={id}>
          <Icon className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden />
          <dt className="w-12 shrink-0 text-slate-500 dark:text-slate-400">{label}</dt>
          <dd className="min-w-0 break-words text-slate-800 dark:text-slate-100">{says}</dd>
        </div>
      ))}
    </dl>
  );
}
