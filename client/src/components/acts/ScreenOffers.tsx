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
import { useActsHere, useClaim } from "@/components/acts/ScreenActs";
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

/** Why some of what is here is on no card, each with how many it is so for. */
const leftOut = (does: Does, n: { already: number; unseen: number; cant: number }): string[] => [
  ...(n.already ? [`${n.already} ${n.already === 1 ? "is" : "are"} done already`] : []),
  ...(n.unseen ? [`${n.unseen} may be on the private part of your mute list, which can't be read here`] : []),
  ...(n.cant ? [`${n.cant} can't be ${does === "repost" ? "reposted" : "reacted to"}`] : []),
];

export function ScreenOffers({
  offer,
  about,
  onOpen,
}: {
  offer: readonly Does[];
  about: Offered;
  onOpen?: (e: MouseEvent) => void;
}) {
  const here = useActsHere();
  const [opened, setOpened] = useState<HeldAct | null>(null);
  const [opening, setOpening] = useState<Does | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  // How it stands is held above (./ScreenActs), once something came of it.
  const act = opened && (here?.acts.find((a) => a.id === opened.id) ?? opened);
  useClaim(act?.id);
  if (!here) return null;

  const open = async (does: Does) => {
    const me = activePubkey();
    if (!me) return;
    setSaid(null);
    setOpening(does);
    const people = isOnPeople(does) ? about.people.filter((p) => p.pubkey !== me) : [];
    // A post kept with its conversation has lost its signature, and is read again before it is signed for.
    const posts = isOnPeople(does) ? [] : about.posts.filter((p) => !cantAnswer({ ...p.event, sig: p.event.sig || "-" })); // prettier-ignore
    const cant = isOnPeople(does) ? 0 : about.posts.length - posts.length;
    try {
      const keys = keysOf({ people, posts });
      const { already, unseen = new Set<string>() } = keys.length
        ? // eslint-disable-next-line no-restricted-syntax -- relay probe: how it stands now, before a write the person asked for
          await standingOf(does, keys, me)
        : { already: new Set<string>() };
      const stays = (key: string) => !already.has(key) && !unseen.has(key);
      const left = {
        people: people.filter((p) => stays(p.pubkey)),
        posts: posts.filter((p) => stays(p.event.id)),
      };
      const why = leftOut(does, { already: already.size, unseen: unseen.size, cant });
      const some = left.people.length || left.posts.length;
      if (some) {
        setSaid(why.length ? `Not listed: ${why.join(", and ")}.` : null);
        setOpened({
          ...held({ id: `action-${randomTail()}`, does, ...left, ...(does === "react" && { emoji: LIKE }) }, "waiting"),
          screen: here.screen,
        });
      } else if (already.size && already.size === keys.length && !cant)
        setSaid(`${verbOf(does)}: that's done already, for everything here.`);
      else
        setSaid(
          why.length
            ? `${verbOf(does)}: nobody and nothing here to do it for. ${why.join(", and ")}.`
            : `${verbOf(does)}: only you are here.`,
        );
    } catch (e) {
      setSaid(`${e instanceof Error ? e.message : "That couldn't be read"}. Try again.`);
    } finally {
      setOpening(null);
    }
  };
  const close = () => {
    setSaid(null);
    setOpened(null);
  };
  const note = said && (
    <p className="text-xs text-slate-500 dark:text-slate-400" role="status">
      {said}
    </p>
  );

  if (act)
    return (
      <div className="space-y-2" data-noopen="">
        <ActCard
          key={act.id}
          act={act}
          working={here.signing === act.id}
          held={here.signing !== null}
          // Whom a program picked, the person looks at one by one before anything is taken away or said of them.
          picked={act.does === "follow"}
          onConfirm={(keys, reason) => here.press(act, keys, reason)}
          onDecline={close}
          onUndo={() => here.undo(act)}
          onOpen={onOpen}
        />
        {act.state === "waiting" && note}
        {act.state !== "waiting" && here.signing !== act.id && (
          <button type="button" className="text-xs text-slate-500 hover:underline dark:text-slate-400" onClick={close}>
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
              disabled={opening !== null || here.signing !== null}
              data-testid={`screen-offer-${does}`}
            >
              <Icon className={opening === does ? "animate-spin" : undefined} aria-hidden /> {verbOf(does)}…
            </Button>
          );
        })}
      </div>
      {note}
    </div>
  );
}
