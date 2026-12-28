/**
 * What a turn of the Brainstorm Assistant's chat did on relays itself (services/assistant/relayLab): each
 * REQ, COUNT, EVENT, AUTH and NIP-11 read, to which relay, as whom, and what came of it. Shown so
 * nothing it sends or signs is unseen: an AUTH as the person says so.
 */
import { Ban, Check, X } from "lucide-react";
import type { LabAction } from "@/services/assistant/relayLab";

const hostOf = (url: string) => {
  try {
    const u = new URL(url);
    return `${u.host}${u.pathname.replace(/\/+$/, "")}`;
  } catch {
    return url;
  }
};

const asSaid = (as: LabAction["as"]) => (as === "me" ? "as you" : as === "none" ? "" : `as ${as}`);

export function RelayCard({ actions }: { actions: LabAction[] }) {
  if (!actions.length) return null;
  const refused = actions.filter((a) => a.outcome === "refused").length;
  const failed = actions.filter((a) => a.outcome === "failed").length;
  const relays = new Set(actions.map((a) => hostOf(a.relay))).size;
  return (
    <details className="pl-8 text-xs text-slate-500 dark:text-slate-400" data-testid="assistant-relays">
      <summary className="cursor-pointer select-none">
        {actions.length} relay {actions.length === 1 ? "action" : "actions"} on {relays}{" "}
        {relays === 1 ? "relay" : "relays"}
        {refused ? `, ${refused} refused` : ""}
        {failed ? `, ${failed} unanswered` : ""}
      </summary>
      <ol className="mt-1 space-y-0.5 font-mono text-[11px]">
        {actions.map((a, i) => (
          <li key={i} className="flex items-start gap-1.5" data-testid="assistant-relay-action">
            {a.outcome === "answered" ? (
              <Check className="mt-0.5 h-3 w-3 shrink-0 text-emerald-600" aria-label="answered" />
            ) : a.outcome === "refused" ? (
              <Ban className="mt-0.5 h-3 w-3 shrink-0 text-slate-500" aria-label="refused" />
            ) : (
              <X className="mt-0.5 h-3 w-3 shrink-0 text-amber-600" aria-label="unanswered" />
            )}
            <span className="break-all">
              <span className="font-semibold">{a.op}</span> {hostOf(a.relay)}
              {asSaid(a.as) && <span className={a.as === "me" ? "text-brand-link" : ""}> {asSaid(a.as)}</span>}:{" "}
              {a.result}
            </span>
          </li>
        ))}
      </ol>
    </details>
  );
}
