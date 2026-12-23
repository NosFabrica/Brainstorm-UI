/** What the conversation holds of something a turn proposed doing (lib/assistant/actions): where its card stands. */
import { isDoes, lessDone, type Act, type HeldAct } from "@/lib/assistant/actions/act";

/** An act proposed, by its id. The act itself is held apart (`HeldAct`). */
export type ActEntry = { kind: "act"; id: string };

export const actEntries = (acts: Act[]): ActEntry[] => acts.map((a) => ({ kind: "act", id: a.id }));

/** Of a post in an act no longer waiting, how much is kept: enough to show which it was. */
const KEPT_OF_IT = 300;

/** The acts as they are kept: a post in one that is over, less the most of its words. It is read again to be signed for. */
export const keepActs = (acts: HeldAct[]): HeldAct[] =>
  acts.map((act) =>
    act.state === "waiting" || !act.posts.length
      ? act
      : {
          ...act,
          posts: act.posts.map((p) =>
            p.event.content.length > KEPT_OF_IT
              ? { ...p, event: { ...p.event, content: p.event.content.slice(0, KEPT_OF_IT), sig: "" } }
              : p,
          ),
        },
  );

/** An act read back from the browser, where it is one. */
export const isHeldAct = (a: Partial<HeldAct> | null): a is HeldAct =>
  typeof a?.id === "string" &&
  isDoes(a.does) &&
  typeof a.state === "string" &&
  [a.people, a.posts, a.done, a.left, a.made].every(Array.isArray);

/**
 * The acts held, with those a turn proposed: one put right takes the place of the one it replaces, where that
 * still waits. One being signed stays, to say what comes of it, and whoever it is done for leaves the new one.
 */
export const withActs =
  (fresh: HeldAct[], signing: string | null = null) =>
  (was: HeldAct[]): HeldAct[] => [
    ...was.filter((a) => a.id === signing || !(a.state === "waiting" && fresh.some((f) => f.replaces === a.id))),
    ...fresh.map((f) => was.reduce(lessDone, f)),
  ];
