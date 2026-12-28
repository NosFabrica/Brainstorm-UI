/**
 * Something the chat proposed doing, or a screen offered, to people or posts (lib/assistant/actions/act): who and what it is
 * for, every one listed and each theirs to untick, and the button that does it. Nothing is signed
 * until that is pressed (docs/adr/0017).
 */
import { useId, useMemo, useState, type MouseEvent } from "react";
import { Link } from "wouter";
import { Globe, Loader2 } from "lucide-react";
import { DefaultAvatarImg } from "@/components/share/DefaultAvatarImg";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useLiveProfiles } from "@/hooks/useLiveProfile";
import {
  ACT_MOST,
  REPORT_REASONS,
  didWords,
  doWords,
  isOnPeople,
  keysOf,
  people,
  posts,
  reasonWord,
  signsEach,
  type HeldAct,
} from "@/lib/assistant/actions/act";
import { nameIn, shortNpub } from "@/lib/displayName";
import { plainTextPreview } from "@/lib/noteContent";
import { eventPath, profilePath } from "@/lib/shareId";

const LINK = "min-w-0 flex-1 hover:underline";
const QUIET =
  "text-xs text-slate-500 hover:text-slate-900 hover:underline disabled:opacity-50 dark:text-slate-400 dark:hover:text-slate-100";

export function ActCard({
  act,
  working,
  held = false,
  picked = true,
  onConfirm,
  onDecline,
  onUndo,
  onOpen,
}: {
  act: HeldAct;
  /** It is being signed, or undone. */
  working: boolean;
  /** Something is being signed, this or another: one at a time. */
  held?: boolean;
  /** Whether all of them start ticked: where the person asked for these. Else each is theirs to tick. */
  picked?: boolean;
  /** Pressed, for these of them (a pubkey, or a post's id), with a report's reason. */
  onConfirm: (keys: string[], reason?: string) => void;
  onDecline: () => void;
  onUndo: () => void;
  onOpen?: (e: MouseEvent) => void;
}) {
  const stuck = working || held;
  const all = useMemo(() => keysOf(act), [act]);
  const id = useId();
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set(picked || all.length === 1 ? all : []));
  const [reason, setReason] = useState(act.reason);
  const authors = useMemo(
    () => [...act.people.map((p) => p.pubkey), ...act.posts.map((p) => p.event.pubkey)],
    [act.people, act.posts],
  );
  const profiles = useLiveProfiles(authors);
  const waiting = act.state === "waiting";
  const chosen = all.filter((key) => ticked.has(key));
  const most = ACT_MOST[act.does];
  const count = isOnPeople(act.does) ? people : posts;
  const toggle = (key: string) =>
    setTicked((was) => {
      const now = new Set(was);
      if (!now.delete(key)) now.add(key);
      return now;
    });
  const rows = [
    ...act.people.map(({ pubkey, name }) => {
      const profile = profiles.get(pubkey);
      const called = nameIn(profile) ?? name;
      return { key: pubkey, called, says: shortNpub(pubkey), href: profilePath(pubkey), picture: profile?.picture };
    }),
    ...act.posts.map(({ event, author }) => {
      const profile = profiles.get(event.pubkey);
      const says = plainTextPreview(event.content, 140) || "No text";
      return {
        key: event.id,
        called: nameIn(profile) ?? author,
        says,
        href: eventPath(event),
        picture: profile?.picture,
      };
    }),
  ];
  // Once it is done, whom it was done for; before, everyone it could be.
  const shown = waiting || act.state === "failed" || act.state === "declined" || !act.done.length ? rows : rows.filter((r) => act.done.includes(r.key)); // prettier-ignore

  return (
    <Card className="space-y-3 p-3" data-testid="act-card" data-does={act.does} data-state={act.state}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="min-w-0 text-sm font-semibold text-slate-900 dark:text-slate-100">
          {act.state === "done" || act.state === "left"
            ? didWords(act, act.done.length)
            : act.state === "undone"
              ? "Undone"
              : act.unsure
                ? `${doWords(act, all.length)}: not confirmed`
                : `${doWords(act, all.length)}${waiting ? "?" : ""}`}
        </h3>
        {waiting && all.length > 1 && (
          <button
            type="button"
            className={QUIET}
            disabled={stuck}
            onClick={() => setTicked(new Set(chosen.length ? [] : all.slice(0, most)))}
            data-testid="act-all"
          >
            {chosen.length ? "Untick all" : all.length > most ? `Tick the first ${most}` : "Tick all"}
          </button>
        )}
      </div>

      <ul
        className="max-h-72 space-y-1 overflow-y-auto overscroll-contain"
        data-testid="act-list"
        aria-label={count(shown.length)}
      >
        {shown.map((row) => (
          <li key={row.key} className="flex items-center gap-2.5 rounded-lg py-1" data-testid="act-row">
            {waiting && all.length > 1 && (
              <Checkbox
                id={`${id}-${row.key}`}
                checked={ticked.has(row.key)}
                onCheckedChange={() => toggle(row.key)}
                disabled={stuck}
                aria-label={`${row.called}, ${row.says}`}
              />
            )}
            <Avatar className="h-7 w-7">
              {row.picture ? <AvatarImage src={row.picture} alt="" className="object-cover" /> : null}
              <AvatarFallback className="overflow-hidden rounded-full">
                <DefaultAvatarImg />
              </AvatarFallback>
            </Avatar>
            <Link href={row.href} onClick={onOpen} className={LINK}>
              <span className="block truncate text-sm text-slate-900 dark:text-slate-100">{row.called}</span>
              <span className="block truncate text-xs text-slate-500 dark:text-slate-400">{row.says}</span>
            </Link>
          </li>
        ))}
      </ul>

      {waiting && act.does === "report" && (
        <div className="space-y-1.5">
          <Select value={reason} onValueChange={setReason} disabled={stuck}>
            <SelectTrigger aria-label="Reason" data-testid="act-reason">
              <SelectValue placeholder="Pick a reason" />
            </SelectTrigger>
            <SelectContent>
              {REPORT_REASONS.map((r) => (
                <SelectItem key={r} value={r}>
                  {reasonWord(r)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {act.note && <p className="text-sm text-slate-700 dark:text-slate-200">Said with it: “{act.note}”</p>}
        </div>
      )}

      {waiting ? (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              size="sm"
              onClick={() => onConfirm(chosen, reason)}
              disabled={stuck || !chosen.length || chosen.length > most || (act.does === "report" && !reason)}
              data-testid="act-confirm"
            >
              {working && <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden />}
              {chosen.length ? doWords(act, chosen.length) : "Tick some first"}
            </Button>
            <button type="button" className={QUIET} onClick={onDecline} disabled={stuck} data-testid="act-decline">
              Not now
            </button>
          </div>
          <p className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <Globe className="h-3.5 w-3.5 shrink-0" aria-hidden />
            {chosen.length > most
              ? `${count(most)} is the most you can do at once.`
              : `Public, under your name.${signsEach(act.does) && chosen.length > 1 ? " Each one is signed separately." : ""}`}
          </p>
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs" data-testid="act-state">
          {act.state !== "done" && act.state !== "undone" && (
            <span className="text-slate-500 dark:text-slate-400">
              {act.state === "declined"
                ? "Nothing changed."
                : act.state === "failed"
                  ? act.unsure
                    ? act.error
                    : `Nothing was done. ${act.error ?? "Try again."}`
                  : `The other ${act.left.length} didn't go through. ${act.error ?? ""}`}
            </span>
          )}
          {(act.state === "left" || act.state === "failed") && act.left.length > 0 && (
            <button
              type="button"
              className="text-brand-link hover:underline disabled:opacity-50"
              onClick={() => onConfirm(act.left, act.reason)}
              disabled={stuck}
              data-testid="act-retry"
            >
              {act.state === "failed" ? "Try again" : `Try the other ${act.left.length}`}
            </button>
          )}
          {act.undoError && <span className="text-slate-500 dark:text-slate-400">Not undone. {act.undoError}</span>}
          {(act.done.length > 0 || act.unsure) && (
            <button
              type="button"
              className="text-brand-link hover:underline disabled:opacity-50"
              onClick={onUndo}
              disabled={stuck}
              data-testid="act-undo"
            >
              {working ? "Undoing…" : "Undo"}
            </button>
          )}
        </div>
      )}
    </Card>
  );
}
