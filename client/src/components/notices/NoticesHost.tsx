/**
 * Mounted once, after the page: watches for what others say to the reader, counts what is new for
 * the bell, and, where they switched it on, has the device show it while Brainstorm is open and
 * nobody is looking. Never a sound. A closed app hears nothing: that needs a server (the team's).
 */
import { useEffect, useRef } from "react";
import { filter, firstValueFrom, of, timeout } from "rxjs";
import { useLocation } from "wouter";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { useLiveProfiles } from "@/hooks/useLiveProfile";
import { useNotices } from "@/hooks/useNotices";
import { askOnce } from "@/lib/askOnce";
import { nameIn, profileName } from "@/lib/displayName";
import { eventStore } from "@/lib/eventStore";
import { profileContentOf } from "@/lib/profileContent";
import { plainTextPreview } from "@/lib/noteContent";
import { markNoticesSeen, readNoticePrefs, setNoticeCount, useNoticePrefs } from "@/lib/noticePrefs";
import { isNew, type NoticeRow } from "@/lib/notices";
import { didWhat } from "@/lib/noticeText";
import { showAppNotification } from "@/lib/serviceWorker";
import { eventPath } from "@/lib/shareId";
import { eachMinute, fetchNotices } from "@/services/notices";

/** Asked for again each time: a relay can take a post some minutes after it was written. */
const OVERLAP_S = 15 * 60;
const attending = () => document.visibilityState === "visible" && document.hasFocus();
/** Worth breaking in for: said to the reader. A repost, or talk further down a conversation, waits in the list. */
const INTERRUPTS: readonly NoticeRow["what"][] = ["reply", "comment", "quote", "mention"];

/** Their name, waited for a moment where it is still on its way: said once, it can't be put right. */
async function nameSoon(pubkey: string, known: string | undefined): Promise<string> {
  if (known) return known;
  const profile = await firstValueFrom(
    eventStore.replaceable({ kind: 0, pubkey }).pipe(
      filter((e) => !!e),
      timeout({ first: 3000, with: () => of(undefined) }),
    ),
  );
  return profileName(profileContentOf(profile as never), pubkey);
}

export default function NoticesHost() {
  const me = useActiveAccountDisplay()?.pubkey;
  return me ? <Watching key={me} me={me} /> : null;
}

function Watching({ me }: { me: string }) {
  const [, navigate] = useLocation();
  const prefs = useNoticePrefs(me);
  const { you, aboutOf, placed } = useNotices(me);
  const seenAt = prefs.seenAt ?? Infinity;

  useEffect(() => {
    // The first time on this device, what is already there is not news.
    if (readNoticePrefs(me).seenAt === undefined) markNoticesSeen(me, Math.floor(Date.now() / 1000));
    return () => setNoticeCount(0);
  }, [me]);
  // What is new, asked for each minute; it lands in the EventStore, which `useNotices` reads.
  useEffect(() => {
    let upTo = Date.now();
    const look = () => {
      const now = Date.now();
      const since = Math.floor(upTo / 1000) - OVERLAP_S;
      // Not reached: the next look goes back to where this one did.
      askOnce(`notices-new:${me}`, { minMs: 25_000 }, () => fetchNotices(me, { since }))?.then(
        () => (upTo = now),
        () => {},
      );
    };
    return eachMinute(look, () => readNoticePrefs(me).device);
  }, [me]);

  const fresh = you.filter((row) => isNew(row, seenAt));
  useEffect(() => setNoticeCount(fresh.length), [fresh.length]);

  const names = useLiveProfiles(fresh.map((row) => row.event.pubkey));
  const told = useRef(new Set<string>());
  const since = useRef(Math.floor(Date.now() / 1000));
  useEffect(() => {
    // Told once, so not before it is known what each is: a reply reads as talk further down until then.
    if (!placed) return;
    for (const row of fresh) {
      const { event } = row;
      if (told.current.has(event.id)) continue;
      told.current.add(event.id);
      // Written before the app was opened: the bell says so.
      if (event.created_at < since.current - 120 || !INTERRUPTS.includes(row.what) || attending()) continue;
      if (!prefs.device || typeof Notification === "undefined" || Notification.permission !== "granted") continue;
      const did = didWhat(row, aboutOf(row));
      const url = eventPath(event);
      const shown = { body: plainTextPreview(event.content, 140), tag: event.id, silent: true };
      void (async () => {
        const title = `${await nameSoon(event.pubkey, nameIn(names.get(event.pubkey)))} ${did}`;
        if (await showAppNotification(title, { ...shown, url }).catch(() => false)) return;
        try {
          // No worker (development, or a browser without one): a computer still takes this.
          const n = new Notification(title, { ...shown, icon: "/icons/icon-192.png" });
          n.onclick = () => {
            window.focus();
            navigate(url);
            n.close();
          };
        } catch {
          // A phone with no worker: there is no way onto its tray.
        }
      })();
    }
  });
  return null;
}
