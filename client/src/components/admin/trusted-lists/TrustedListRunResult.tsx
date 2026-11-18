import { useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { TrustedListMembers } from "./TrustedListMembers";
import { Chip } from "@/components/ui/chip";
import { StatTile } from "@/components/ui/stat-tile";
import type { Tone } from "@/lib/tones";
import { kindTypeLabel } from "@/lib/kindLabel";
import type { TrustedListRunData, TrustedListTagResult } from "@/services/api";

const STATUS: Record<TrustedListTagResult["status"], { label: string; tone: Tone }> = {
  published: { label: "Published", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  retracted: { label: "Retracted", tone: "neutral" },
};

/** Why a run published nothing, and what the admin can do about it. */
const EMPTY: Record<NonNullable<TrustedListRunData["empty_reason"]>, { title: string; body: string }> = {
  no_taggings_ingested: {
    title: "No taggings yet",
    body: "No taggings have reached the server yet, so there was nothing to build lists from. Nothing was published or retracted.",
  },
  no_qualifying_asserters: {
    title: "Nobody they trust has tagged anyone",
    body: "Usually their trust network hasn't been calculated yet — calculate it from the Users tab, then publish again. Nothing was published or retracted.",
  },
  no_tags_met_use_threshold: {
    title: "No tag qualified",
    body: "No tag was used by enough people they trust, so there's nothing to publish. Their older lists were retracted.",
  },
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What a list of things holds (its `tagging-target`): a kind in words, else the list header's name. */
function targetWord(t: TrustedListTagResult): string | null {
  const target = t.tagging_target?.trim();
  if (!target || t.kind === 30392) return null;
  return /^\d+$/.test(target) ? kindTypeLabel(Number(target)) : target;
}

/** What one run did for one observer: the counts, then every list it touched. */
export function TrustedListRunResult({ run, observerName }: { run: TrustedListRunData; observerName: string }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="space-y-4" data-testid="trusted-lists-result">
      <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
        Published {plural(run.published, "list", "lists")} for {observerName}
        {run.signing_pubkey && (
          <span className="font-normal text-slate-500 dark:text-slate-400">
            {" "}
            · signed by {run.signing_pubkey.slice(0, 8)}…
          </span>
        )}
      </p>
      {run.empty_reason && EMPTY[run.empty_reason] && (
        <Alert data-testid="trusted-lists-empty">
          <AlertTitle>{EMPTY[run.empty_reason].title}</AlertTitle>
          <AlertDescription>{EMPTY[run.empty_reason].body}</AlertDescription>
        </Alert>
      )}
      {/* Lists of tagged notes and list items need taggings of notes and items, which reach the
          server separately from taggings of people; a run holding none builds people lists only and
          says nothing — the reason a list's search tab offers no tag filters. */}
      {run.event_taggings_in_store === 0 && run.taggings_in_store > 0 && (
        <Alert data-testid="trusted-lists-no-content">
          <AlertTitle>No lists of tagged notes or items</AlertTitle>
          <AlertDescription>
            The server holds {plural(run.taggings_in_store, "tagging", "taggings")} of people but none of notes or list
            items, so it built people lists only. Taggings of notes and items reach it through its relay&apos;s tag
            stream; a server admin can backfill them (brainstorm_server <code>scripts/backfill_event_taggings.py</code>
            ).
          </AlertDescription>
        </Alert>
      )}
      {run.content_skipped_reason && (
        <Alert data-testid="trusted-lists-content-skipped">
          <AlertTitle>Lists of tagged notes and items were skipped</AlertTitle>
          <AlertDescription>{run.content_skipped_reason}</AlertDescription>
        </Alert>
      )}
      {run.event_taggings_in_store !== undefined && (
        <p className="text-xs text-slate-500 dark:text-slate-400" data-testid="trusted-lists-taggings-held">
          Taggings held: {run.taggings_in_store.toLocaleString()} of people ·{" "}
          {run.event_taggings_in_store.toLocaleString()} of notes and items
          {!!run.unresolved_targets &&
            ` · ${plural(run.unresolved_targets, "tagged thing", "tagged things")} not found`}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <StatTile compact label="Qualifying asserters" value={run.qualifying_asserters} />
        <StatTile compact label="Lists" value={run.dictionary_size} />
        <StatTile compact label="Published" value={run.published} tone="success" />
        <StatTile compact label="Failed" value={run.failed} tone={run.failed > 0 ? "danger" : "neutral"} />
        <StatTile compact label="Retracted" value={run.retracted} tone="neutral" />
      </div>
      {run.tags.length > 0 && (
        <ul className="space-y-1.5">
          {run.tags.map((t) => (
            <li
              key={t.d_tag}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-900/60"
              data-testid={`trusted-list-row-${t.slug}`}
            >
              <span className="min-w-0 truncate text-sm font-medium text-slate-900 dark:text-slate-100" title={t.d_tag}>
                {t.slug}
                {/* A list of things says what was tagged: "espresso · Books". */}
                {targetWord(t) && (
                  <span
                    className="font-normal text-slate-500 dark:text-slate-400"
                    data-testid={`trusted-list-target-${t.slug}`}
                  >
                    {" "}
                    · {targetWord(t)}
                  </span>
                )}
              </span>
              <Chip tone={STATUS[t.status].tone} size="sm">
                {STATUS[t.status].label}
              </Chip>
              {/* Its own line on a phone, beside the name on a desk. */}
              <span
                className="basis-full text-xs text-slate-500 dark:text-slate-400 sm:basis-auto"
                data-testid={`trusted-list-meta-${t.slug}`}
              >
                {t.status === "retracted"
                  ? "No longer qualifies"
                  : `${plural(t.member_count, "member", "members")} · ${plural(t.taggings_considered, "tagging", "taggings")}`}
              </span>
              {t.status === "failed" && t.error && (
                <span className="basis-full text-xs text-red-600 dark:text-red-400">{t.error}</span>
              )}
              {/* Only a published list has anything on the relay to read back. */}
              {t.status === "published" && run.signing_pubkey && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="ml-auto h-7 text-xs"
                  onClick={() => setOpen((o) => (o === t.d_tag ? null : t.d_tag))}
                  data-testid={`trusted-list-view-${t.slug}`}
                >
                  {open === t.d_tag ? "Hide list" : "View list"}
                </Button>
              )}
              {open === t.d_tag && run.signing_pubkey && (
                <TrustedListMembers
                  observer={run.observer}
                  signingPubkey={run.signing_pubkey}
                  dTag={t.d_tag}
                  kind={t.kind}
                  testId={`trusted-list-members-${t.slug}`}
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
