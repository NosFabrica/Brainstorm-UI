/**
 * The Brainstorm Assistant's place in the app: a button on every page that
 * opens a drawer to talk to it (AssistantDrawer). Mounted once at the root
 * (TierThreeProvider), so the conversation goes with the reader from page to
 * page. Light on purpose: for anyone it isn't for yet, nothing more loads.
 * On its own page (/assistant) it draws itself there, full size, and is no
 * drawer: the page hands it the element (hooks/useAssistantPage). A page with room for it beside its
 * own work (/write) hands it that, and has its own button to it.
 *
 * It adds to every list that's on (readyLists), in the one conversation. A
 * list's own page says it's the one on screen (`useAssistant().setPageList`),
 * which the model is told: a thing named there is likelier meant for it. Any other page says what it
 * shows (`useOnScreen`): the chat opened over it offers what can be done with that.
 *
 * A signed-in admin's, or every signed-in reader's where FEATURES.assistantForAll
 * is on: nothing of it shows to anyone else, signed in or not.
 */
import { Suspense, useMemo, useRef, useState, type ReactNode } from "react";
import { FEATURES } from "@/config/featureFlags";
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

const AssistantDrawer = lazyWithReload(() =>
  import("@/components/items/assistant/AssistantDrawer").then((m) => ({ default: m.AssistantDrawer })),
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
  if (saidTo !== whose) {
    setSaidTo(whose);
    setSay(null);
    setHelping(null);
    forgetOpenedPosts();
  }
  // Where it draws itself full size, while its own page is the one on screen.
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [room, setRoom] = useState<BesidePage | null>(null);
  const roomNow = useRef(room);
  const page = useMemo<AssistantPage>(
    () => ({
      beside: (given) => {
        roomNow.current = given;
        setRoom(given);
        setOpen(false);
      },
      hold: (element) => {
        setSlot(element);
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
        else if (typeof text === "object" && "on" in text && text.on?.post)
          setSay({ text: text.text?.trim() ?? "", on: text.on });
        if (roomNow.current) roomNow.current.open();
        else setOpen(true);
      },
      help: (ask, signal) =>
        new Promise((done, failed) => {
          const stop = () => failed(new DOMException("Stopped", "AbortError"));
          if (signal.aborted) return stop();
          signal.addEventListener("abort", stop, { once: true });
          setHelping({ ask, signal, done, failed });
        }),
      setPageList,
      setOnScreen: (on) => {
        if (on?.kind === "post") sawPost(on.on);
        setOnScreen(on);
      },
    }),
    [],
  );
  // Signed in, and an admin, or anyone signed in where it's open to all: no setting of a browser's says otherwise.
  const mine = !!me?.pubkey && (me.isAdmin === true || FEATURES.assistantForAll);
  return (
    <AssistantContext.Provider value={mine ? api : null}>
      <AssistantPageContext.Provider value={mine ? page : null}>{children}</AssistantPageContext.Provider>
      {mine && (
        <Suspense fallback={null}>
          <AssistantDrawer
            isOpen={isOpen}
            onOpenChange={setOpen}
            pageList={pageList}
            onScreen={onScreen}
            say={say}
            helping={helping}
            me={me?.pubkey ?? null}
            slot={slot ?? room?.element ?? null}
            beside={room}
          />
        </Suspense>
      )}
    </AssistantContext.Provider>
  );
}
