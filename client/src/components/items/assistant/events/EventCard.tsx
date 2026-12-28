/**
 * A Nostr event the chat proposed (lib/assistant/events/propose), for the person to sign: every word and
 * tag of it, and what it replaces or takes away. The app writes what the card says of it, never the model,
 * and nothing is signed until its button is pressed (docs/adr/0018).
 */
import type { MouseEvent } from "react";
import { Link } from "wouter";
import { Globe, Loader2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { isReplaced } from "@/lib/assistant/events/kinds";
import { calledOf, fieldsChanged, type HeldEvent } from "@/lib/assistant/events/propose";
import { eventPath } from "@/lib/shareId";

const QUIET =
  "text-xs text-slate-500 hover:text-slate-900 hover:underline disabled:opacity-50 dark:text-slate-400 dark:hover:text-slate-100";
const BOX =
  "max-h-60 overflow-y-auto overscroll-contain whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-2 text-xs text-slate-800 dark:bg-slate-800/60 dark:text-slate-200";

/** Text as it is: characters that hide, or turn what follows them around, are written out. Joiners make emoji and script. */
const plain = (text: string) =>
  text.replace(/(?![\n\t\u200c\u200d])[\p{Cc}\p{Cf}]/gu, (c) => {
    const code = c.codePointAt(0)!.toString(16);
    return code.length > 4 ? `\\u{${code}}` : `\\u${code.padStart(4, "0")}`;
  });

function Tags({ title, tags, testId }: { title: string; tags: string[][]; testId: string }) {
  if (!tags.length) return null;
  return (
    <div className="space-y-1" data-testid={testId}>
      <h4 className="text-xs font-medium text-slate-600 dark:text-slate-300">
        {title} ({tags.length})
      </h4>
      <ul className={`${BOX} space-y-0.5 font-mono`}>
        {tags.map((t, i) => (
          <li key={i} className="break-all">
            {plain(JSON.stringify(t))}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function EventCard({
  event,
  working,
  held = false,
  onSign,
  onDecline,
  onDelete,
  onOpen,
}: {
  event: HeldEvent;
  /** It is being signed. */
  working: boolean;
  /** Something is being signed, this or another: one at a time. */
  held?: boolean;
  onSign: () => void;
  onDecline: () => void;
  onDelete: () => void;
  onOpen?: (e: MouseEvent) => void;
}) {
  const stuck = working || held;
  const { state, was, signed } = event;
  const called = calledOf(event);
  const named = called.toLowerCase().startsWith("kind ") ? called : `${called} (kind ${event.kind})`;
  const fields = fieldsChanged(event);
  const newContent = !was || was.content !== event.content;
  const out = state === "done" || state === "undone";
  return (
    <Card className="space-y-3 p-3" data-testid="event-card" data-state={state}>
      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
        {state === "done" ? "Published" : state === "undone" ? "Deletion asked for" : was ? "Change" : "Publish"}:{" "}
        {named}
      </h3>

      {was && !out && (
        <p className="text-xs text-slate-600 dark:text-slate-300" data-testid="event-replaces">
          Replaces your version from {new Date(was.created_at * 1000).toLocaleString()}. Only what is below changes.
        </p>
      )}
      {event.kind === 5 && !out && (
        <p className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400" data-testid="event-warning">
          <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          Asks relays to delete what is named below. This can't be taken back.
        </p>
      )}

      {fields ? (
        <dl className={`${BOX} space-y-2`} data-testid="event-fields" hidden={!fields.length}>
          {fields.map(({ field, from, to }) => (
            <div key={field}>
              <dt className="font-medium">{plain(field)}</dt>
              {from !== undefined && (
                <dd className="break-all text-slate-500 line-through dark:text-slate-400">{plain(from)}</dd>
              )}
              <dd className="break-all">{to === undefined ? "Taken out" : plain(to) || "(empty)"}</dd>
            </div>
          ))}
        </dl>
      ) : (
        newContent && (
          <>
            {!!was?.content && (
              <div className="space-y-1" data-testid="event-was">
                <h4 className="text-xs font-medium text-slate-600 dark:text-slate-300">Content now</h4>
                <div className={BOX}>{plain(was.content)}</div>
              </div>
            )}
            <div className="space-y-1" data-testid="event-content">
              {!!was?.content && (
                <h4 className="text-xs font-medium text-slate-600 dark:text-slate-300">New content</h4>
              )}
              <div className={BOX}>{plain(event.content) || "(no content)"}</div>
            </div>
          </>
        )
      )}

      {was ? (
        <>
          <Tags title="Tags taken away" tags={was.removed} testId="event-removed" />
          <Tags title="Tags added" tags={was.added} testId="event-added" />
        </>
      ) : (
        <Tags title="Tags" tags={event.tags} testId="event-tags" />
      )}
      {event.relays.length > 0 && (
        <p className="break-all text-xs text-slate-600 dark:text-slate-300" data-testid="event-relays">
          Also sent to {event.relays.join(", ")}
        </p>
      )}

      {state === "waiting" ? (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <Button size="sm" onClick={onSign} disabled={stuck} data-testid="event-sign">
              {working && <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden />}
              Sign and publish
            </Button>
            <button type="button" className={QUIET} onClick={onDecline} disabled={stuck} data-testid="event-decline">
              Not now
            </button>
          </div>
          <p className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <Globe className="h-3.5 w-3.5 shrink-0" aria-hidden />
            Public, under your name.
          </p>
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs" data-testid="event-state">
          {state === "declined" && <span className="text-slate-500 dark:text-slate-400">Not signed.</span>}
          {event.error && (
            <span className="text-slate-500 dark:text-slate-400">
              {state === "failed" ? `Not published. ${event.error}` : event.error}
            </span>
          )}
          {(state === "failed" || state === "unsure") && (
            <button
              type="button"
              className="text-brand-link hover:underline disabled:opacity-50"
              onClick={onSign}
              disabled={stuck}
              data-testid="event-retry"
            >
              {working ? "Publishing…" : "Try again"}
            </button>
          )}
          {state === "done" && signed && (
            <Link href={eventPath(signed)} onClick={onOpen} className="text-brand-link hover:underline">
              Open it
            </Link>
          )}
          {/* A replaced version isn't brought back by deleting the new one, and a deletion can't be deleted. */}
          {(state === "done" || state === "unsure") && !isReplaced(event.kind) && event.kind !== 5 && (
            <button type="button" className={QUIET} onClick={onDelete} disabled={stuck} data-testid="event-delete">
              Ask relays to delete it
            </button>
          )}
        </div>
      )}
    </Card>
  );
}
