import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ObserverSchedule } from "@/hooks/useObserverSchedule";
import { emptyObserverSchedule } from "@/lib/frontPage/observerSchedule";
import { readTask, type ScheduledTask, type TaskTags } from "@/lib/scheduledTasks";
import { updateObserverSchedule, type ScheduleSave } from "@/services/observerSchedule";

/** No event yet is a schedule that is off: the first edit writes the first one. */
const NONE = emptyObserverSchedule();
const KEEP = (doc: TaskTags) => doc;

export type Edit = (doc: TaskTags) => TaskTags;
const sameTags = (a: TaskTags, b: TaskTags) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** What a save came to. A refusal with no `error` is the reader turning the signature down. */
export type Saved =
  | { ok: true }
  | {
      ok: false;
      error: string | null;
      /** The choice holds on this device all the same: only the reader's other devices don't know it. */
      here?: boolean;
    };
export const SAVED: Saved = { ok: true };

/** An edit the schedule on show doesn't have yet: what it makes it, and, once written, the event it wrote. */
interface Pending {
  doc: TaskTags;
  /** The event it was made on. */
  from: string | null;
  wrote?: { id: string; createdAt: number } | "unnamed";
}

/** Where the last save is, when some of the reader's write relays never take a schedule. */
export interface HeldOn {
  held: number;
  total: number;
  refusing: string[];
}

export interface ScheduleEdits {
  /** The schedule's tags with the last edit in them; null until they can be read, or with no schedule. */
  doc: TaskTags | null;
  schedule: ScheduledTask | null;
  saving: boolean;
  heldOn: HeldOn | null;
  /**
   * Applies `change` in one signature. One at a time: a second is refused while one is out.
   * `atOnce` shows it before it is written, and takes it back if it isn't. `write`: what writes
   * it, where that isn't a plain edit (services/printJob `writePublish`); null when it didn't try.
   */
  save: (
    change: Edit,
    how?: { atOnce?: boolean; write?: (edit: Edit) => Promise<ScheduleSave | null> },
  ) => Promise<Saved>;
}

/**
 * Every edit "Your paper" makes to the reader's Observer schedule, and the schedule as those
 * edits leave it. An edit is an overlay on what the hook shows, never a cache write
 * (lib/listEdits' idea). It stays until the hook shows the event it wrote, or a newer one: the
 * save's own read adds events to the store, and an overlay that dropped on any change would
 * show the old choice again, and let a second save start mid-save.
 *
 * `migrate` is added to every edit that changes something (the remembered model's migration);
 * one that changes nothing writes no event.
 */
export function useScheduleEdits(state: ObserverSchedule, reader: string | null, migrate: Edit = KEEP): ScheduleEdits {
  const held = state.status === "ready" ? state.doc : null;
  const base = held ?? (state.status === "none" ? NONE : null);
  const eventId = state.status === "ready" ? state.eventId : null;
  const createdAt = state.status === "ready" ? state.createdAt : 0;
  const [pending, setPending] = useState<Pending | null>(null);
  const [saving, setSaving] = useState(false);
  const [heldOn, setHeldOn] = useState<HeldOn | null>(null);
  const out = useRef(false);

  const landed =
    !!pending?.wrote &&
    (pending.wrote === "unnamed"
      ? eventId !== pending.from
      : eventId === pending.wrote.id || createdAt > pending.wrote.createdAt);
  useEffect(() => {
    if (landed) setPending(null);
  }, [landed]);
  const doc = !base ? null : !landed && pending ? pending.doc : held;
  const schedule = useMemo(() => (doc ? readTask(doc, reader ?? undefined) : null), [doc, reader]);

  const latest = useRef({ base, doc, eventId, migrate });
  latest.current = { base, doc, eventId, migrate };
  const save = useCallback<ScheduleEdits["save"]>(async (change, how = {}) => {
    const now = latest.current;
    if (out.current) return { ok: false, error: null };
    let next: TaskTags;
    try {
      next = change(now.doc ?? now.base ?? NONE);
    } catch (err) {
      // An edit the format doesn't allow (a time with no weekday).
      return { ok: false, error: err instanceof RangeError ? err.message : "That couldn't be saved." };
    }
    out.current = true;
    setSaving(true);
    if (how.atOnce) setPending({ doc: next, from: now.eventId });
    try {
      const outcome = await (how.write ?? updateObserverSchedule)((d) => {
        const edited = change(d);
        return sameTags(edited, d) ? d : now.migrate(edited);
      });
      if (!outcome) {
        setPending(null);
        return { ok: false, error: "You've switched accounts, so this wasn't saved." };
      }
      if (!outcome.success) {
        setPending(null);
        return { ok: false, error: outcome.cancelled ? null : (outcome.error ?? "Couldn't save it to your schedule.") };
      }
      // Nothing to keep it in, and none made for it: whoever asked holds the choice.
      if (outcome.absent) {
        setPending(null);
        return SAVED;
      }
      setPending({
        doc: outcome.doc ?? next,
        from: now.eventId,
        wrote: outcome.id ? { id: outcome.id, createdAt: outcome.createdAt ?? 0 } : "unnamed",
      });
      setHeldOn(
        outcome.refusing?.length
          ? { held: outcome.accepted ?? 0, total: outcome.total ?? 0, refusing: outcome.refusing }
          : null,
      );
      return SAVED;
    } finally {
      out.current = false;
      setSaving(false);
    }
  }, []);

  return { doc, schedule, saving, heldOn, save };
}
