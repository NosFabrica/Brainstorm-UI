/**
 * What a screen offers doing to a list of what it found: a button for each act its program named
 * (lib/assistant/screens/view `offer`), in the app's own words. Pressing one opens the act's card with
 * everyone on it, none of them ticked but for a follow; the program has no part in it from there (docs/adr/0017).
 */
import { useState, type MouseEvent } from "react";
import { Flag, Heart, Loader2, Repeat2, UserMinus, UserPlus, Volume2, VolumeX, type LucideIcon } from "lucide-react";
import type { NostrEvent } from "nostr-tools";
import { ActCard } from "@/components/acts/ActCard";
import { Button } from "@/components/ui/button";
import { activePubkey } from "@/accounts/display";
import { randomTail } from "@/lib/listItem";
import { held, isOnPeople, keysOf, verbOf, type Does, type HeldAct } from "@/lib/assistant/actions/act";
import { cantAnswer } from "@/lib/postTemplate";
import { LIKE } from "@/lib/reactionTemplate";
import { usePressAct } from "@/components/acts/usePressAct";
import { standingOf } from "@/services/assistant/actions";

const ICONS: Record<Does, LucideIcon> = {
  follow: UserPlus,
  unfollow: UserMinus,
  mute: VolumeX,
  unmute: Volume2,
  report: Flag,
  repost: Repeat2,
  react: Heart,
};

export interface Offered {
  people: { pubkey: string; name: string }[];
  posts: { event: NostrEvent; author: string }[];
}

export function ScreenOffers({
  offer,
  about,
  onAct,
  onOpen,
}: {
  offer: readonly Does[];
  about: Offered;
  /** Told how one stands each time that changes: the chat tells its model with the next thing said. */
  onAct?: (act: HeldAct) => void;
  onOpen?: (e: MouseEvent) => void;
}) {
  const [act, setAct] = useState<HeldAct | null>(null);
  const [opening, setOpening] = useState<Does | null>(null);
  const [working, setWorking] = useState(false);
  const { press, undo, dialog } = usePressAct(activePubkey());
  const [said, setSaid] = useState<string | null>(null);

  const open = async (does: Does) => {
    const me = activePubkey();
    if (!me) return;
    setSaid(null);
    setOpening(does);
    const people = isOnPeople(does) ? about.people.filter((p) => p.pubkey !== me) : [];
    // A post kept with its conversation has lost its signature, and is read again before it is signed for.
    const posts = isOnPeople(does) ? [] : about.posts.filter((p) => !cantAnswer({ ...p.event, sig: p.event.sig || "-" })); // prettier-ignore
    try {
      // eslint-disable-next-line no-restricted-syntax -- relay probe: how it stands now, before a write the person asked for
      const { already, unseen } = await standingOf(does, keysOf({ people, posts }), me);
      const stays = (key: string) => !already.has(key) && !unseen?.has(key);
      const left = {
        people: people.filter((p) => stays(p.pubkey)),
        posts: posts.filter((p) => stays(p.event.id)),
      };
      if (!left.people.length && !left.posts.length)
        setSaid(`${verbOf(does)}: that's done already, for everything here.`);
      else setAct(held({ id: `action-${randomTail()}`, does, ...left, ...(does === "react" && { emoji: LIKE }) }));
    } catch (e) {
      setSaid(`${e instanceof Error ? e.message : "That couldn't be read"}. Try again.`);
    } finally {
      setOpening(null);
    }
  };

  const settle = (now: HeldAct) => {
    setAct(now);
    if (now.state !== "waiting") onAct?.(now);
  };
  const work = async (run: () => Promise<HeldAct>) => {
    if (working) return;
    setWorking(true);
    try {
      settle(await run());
    } finally {
      setWorking(false);
    }
  };

  if (act)
    return (
      <div className="space-y-2" data-noopen="">
        <ActCard
          key={act.id}
          act={act}
          working={working}
          // Whom a program picked, the person looks at one by one before anything is taken away or said of them.
          picked={act.does === "follow"}
          onConfirm={(keys, reason) => void work(() => press(act, keys, reason))}
          onDecline={() => setAct(null)}
          onUndo={() => void work(() => undo(act))}
          onOpen={onOpen}
        />
        {dialog}
        {act.state !== "waiting" && !working && (
          <button
            type="button"
            className="text-xs text-slate-500 hover:underline dark:text-slate-400"
            onClick={() => setAct(null)}
          >
            Close
          </button>
        )}
      </div>
    );
  return (
    <div className="space-y-1.5" data-noopen="">
      <div className="flex flex-wrap gap-2" data-testid="screen-offers">
        {offer.map((does) => {
          const Icon = opening === does ? Loader2 : ICONS[does];
          return (
            <Button
              key={does}
              type="button"
              size="sm"
              variant="outline"
              className="rounded-full"
              onClick={() => void open(does)}
              disabled={opening !== null}
              data-testid={`screen-offer-${does}`}
            >
              <Icon className={opening === does ? "animate-spin" : undefined} aria-hidden /> {verbOf(does)}…
            </Button>
          );
        })}
      </div>
      {said && (
        <p className="text-xs text-slate-500 dark:text-slate-400" role="status">
          {said}
        </p>
      )}
    </div>
  );
}
