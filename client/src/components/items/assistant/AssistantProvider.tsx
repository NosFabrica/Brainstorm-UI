/**
 * The Brainstorm Assistant's place in the app: a button on every page (Launcher)
 * that opens a drawer to talk to it (AssistantDrawer). The drawer's code, and all it
 * reads, wait until the Assistant is first wanted: opened, on its page, or asked for
 * help, or a hand on its button. For someone who has used it, a long quiet fetches the code ahead. Mounted once at the root
 * (TierThreeProvider), so the conversation goes with the reader from page to
 * page. Light on purpose: for anyone it isn't for yet, nothing more loads.
 * On its own page (/assistant) it draws itself there, full size, and is no
 * drawer: the page hands it the element (hooks/useAssistantPage). A page with room for it beside its
 * own work (/create) hands it that, and has its own button to it.
 *
 * It adds to every list that's on (readyLists), in the one conversation. A
 * list's own page says it's the one on screen (`useAssistant().setPageList`),
 * which the model is told: a thing named there is likelier meant for it. Any other page says what it
 * shows (`useOnScreen`): the chat opened over it offers what can be done with that.
 *
 * A signed-in admin's, or every signed-in reader's where FEATURES.assistantForAll
 * is on: nothing of it shows to anyone else, signed in or not.
 */
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { OverlaySpinner } from "@/components/OverlaySpinner";
import { QuietBoundary } from "@/components/QuietBoundary";
import { FEATURES } from "@/config/featureFlags";
import { toast } from "@/hooks/use-toast";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import {
  AssistantContext,
  useAssistant,
  type Assistant,
  type AssistantOpening,
  type HelpRequest,
} from "@/hooks/useAssistant";
import { AssistantPageContext, type AssistantPage, type BesidePage } from "@/hooks/useAssistantPage";
import type { OnScreen } from "@/lib/assistant/screen/screen";
import type { HeaderEvent } from "@/lib/conceptResolution";
import { lazyWithReload } from "@/lib/lazyWithReload";
import { forgetOpenedPosts, sawPost } from "@/lib/openedPosts";
import { setWarmAssistant } from "@/lib/warmRoutes";
import { CHAT_NAME } from "./chatName";
import { Launcher } from "./Launcher";

const AssistantDrawer = lazyWithReload(() =>
  import("@/components/items/assistant/AssistantDrawer").then((m) => ({ default: m.AssistantDrawer })),
);
// A count on a button: without its code (offline), there is none.
const KeptWaiting = lazy(() =>
  import("./KeptWaiting").then((m) => ({ default: m.KeptWaiting })).catch(() => ({ default: () => null })),
);

export { useAssistant };

export function AssistantProvider({ children }: { children: ReactNode }) {
  const me = useActiveAccountDisplay();
  const [isOpen, setOpen] = useState(false);
  const [pageList, setPageList] = useState<HeaderEvent | null>(null);
  const [onScreen, setOnScreen] = useState<OnScreen | null>(null);
  // What it was opened to say. One of these each time it's asked, so the same words asked twice are put again.
  const [say, setSay] = useState<AssistantOpening | null>(null);
  // Help asked for with the words of an answer: the drawer has the model.
  const [helping, setHelping] = useState<HelpRequest | null>(null);
  // Words waiting for one account are not the next one's to find in its message box.
  const whose = me?.pubkey ?? null;
  const [saidTo, setSaidTo] = useState(whose);
  // The chat is drawn, and its code loaded, from the first time it is wanted, and stays: a
  // conversation started goes on in it with the drawer shut. A hand on its button is wanting it:
  // it reads its lists before it can answer, and that starts then. By whom, so a download one
  // account's hand began doesn't draw it for the next.
  const [wantedBy, setWantedBy] = useState<string | null>(null);
  const wanted = wantedBy === whose;
  // It crashed, or its code couldn't be fetched: away until it is next asked for.
  const [crashed, setCrashed] = useState(false);
  // What waits for the person in it, as KeptWaiting counts it, then the chat itself.
  const [waiting, setWaiting] = useState<number | null>(null);
  // The chat says nothing (null) while it reads its lists: the last count stands until it does.
  const chatCounted = useCallback((count: number | null) => setWaiting((was) => count ?? was), []);
  if (saidTo !== whose) {
    setSaidTo(whose);
    setSay(null);
    setHelping(null);
    setWantedBy(null);
    setCrashed(false);
    setWaiting(null);
    forgetOpenedPosts();
  }
  // Where it draws itself full size, while its own page is the one on screen.
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [room, setRoom] = useState<BesidePage | null>(null);
  const roomNow = useRef(room);
  const place = slot ?? room?.element ?? null;
  if (!wanted && (isOpen || place || helping)) setWantedBy(whose);
  const page = useMemo<AssistantPage>(
    () => ({
      beside: (given) => {
        roomNow.current = given;
        setCrashed(false);
        setRoom(given);
        setOpen(false);
      },
      hold: (element) => {
        setSlot(element);
        setCrashed(false);
        // On its page it is the page. Leaving, it is a drawer again, and shut: not sprung open.
        setOpen(false);
      },
    }),
    [],
  );
  const api = useMemo<Assistant>(
    () => ({
      open: (text) => {
        // A button may hand its click here: only words are something to say.
        if (typeof text === "string" && text.trim()) setSay({ text: text.trim() });
        else if (typeof text === "object" && "about" in text) setSay({ text: "", about: text.about });
        else if (typeof text === "object" && "draft" in text) setSay({ text: "", draft: text.draft });
        else if (typeof text === "object" && "on" in text && text.on?.post)
          setSay({ text: text.text?.trim() ?? "", on: text.on });
        setCrashed(false);
        if (roomNow.current) roomNow.current.open();
        else setOpen(true);
      },
      help: (ask, signal) =>
        new Promise((done, failed) => {
          const stop = () => failed(new DOMException("Stopped", "AbortError"));
          if (signal.aborted) return stop();
          signal.addEventListener("abort", stop, { once: true });
          setCrashed(false);
          setHelping({ ask, signal, done, failed });
        }),
      watchDrafts: (hear) => {
        if (!whose) return () => {};
        let stop: (() => void) | undefined;
        let over = false;
        // Without its code (offline), there are none to tell of.
        void import("./posts/chatDrafts").then(
          (m) => over || (stop = m.watchChatDrafts(whose, hear)),
          () => {},
        );
        return () => {
          over = true;
          stop?.();
        };
      },
      setPageList,
      setOnScreen: (on) => {
        if (on?.kind === "post") sawPost(on.on);
        setOnScreen(on);
      },
    }),
    [whose],
  );
  // Only a hand on its button, so never a reload: the code first, and the chat drawn once it is here.
  const onReach = () => void AssistantDrawer.preload().then((here) => here && setWantedBy(whose));
  const onCrash = () => {
    setCrashed(true);
    setOpen(false);
    helping?.failed(new Error(`${CHAT_NAME} didn't load.`));
    toast({ variant: "destructive", title: `${CHAT_NAME} didn't load`, description: "Reload the page to try again." });
  };
  // Signed in, and an admin, or anyone signed in where it's open to all: no setting of a browser's says otherwise.
  const mine = !!me?.pubkey && (me.isAdmin === true || FEATURES.assistantForAll);
  useEffect(() => {
    if (!mine || !whose) return;
    // For someone who has talked to it. Everyone else gets it on their way to its button.
    setWarmAssistant({
      preload: async () => {
        const used = await import("./KeptWaiting").then((m) => m.hasKeptChat(whose)).catch(() => false);
        if (used) await AssistantDrawer.preload();
      },
    });
    return () => setWarmAssistant(null);
  }, [mine, whose]);
  return (
    <AssistantContext.Provider value={mine ? api : null}>
      <AssistantPageContext.Provider value={mine ? page : null}>{children}</AssistantPageContext.Provider>
      {/* A page it draws itself in, or that keeps room for it, has its own way to it. */}
      {mine && !slot && !room && <Launcher onOpen={() => api.open()} onReach={onReach} waiting={waiting ?? 0} />}
      {mine && whose && !wanted && (
        <Suspense fallback={null}>
          <KeptWaiting me={whose} onWaiting={setWaiting} />
        </Suspense>
      )}
      {mine && wanted && !crashed && (
        <QuietBoundary onCrash={onCrash}>
          <Suspense fallback={isOpen ? <OverlaySpinner /> : null}>
            <AssistantDrawer
              isOpen={isOpen}
              onOpenChange={setOpen}
              pageList={pageList}
              onScreen={onScreen}
              say={say}
              helping={helping}
              me={me?.pubkey ?? null}
              slot={place}
              beside={room}
              onWaiting={chatCounted}
            />
          </Suspense>
        </QuietBoundary>
      )}
    </AssistantContext.Provider>
  );
}
