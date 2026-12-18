/**
 * The Brainstorm Assistant's place in the app: a button on every page that
 * opens a drawer to talk to it (AssistantDrawer). Mounted once at the root
 * (TierThreeProvider), so the conversation goes with the reader from page to
 * page. Light on purpose: for anyone it isn't for yet, nothing more loads.
 * On its own page (/assistant) it draws itself there, full size, and is no
 * drawer: the page hands it the element (hooks/useAssistantPage).
 *
 * It adds to every list that's on (readyLists), in the one conversation. A
 * list's own page says it's the one on screen (`useAssistant().setPageList`),
 * which the model is told: a thing named there is likelier meant for it.
 *
 * A signed-in admin's, or every signed-in reader's where FEATURES.assistantForAll
 * is on: nothing of it shows to anyone else, signed in or not.
 */
import { createContext, Suspense, useContext, useMemo, useState, type ReactNode } from "react";
import { FEATURES } from "@/config/featureFlags";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { AssistantPageContext, type AssistantPage } from "@/hooks/useAssistantPage";
import type { HeaderEvent } from "@/lib/conceptResolution";
import { lazyWithReload } from "@/lib/lazyWithReload";

const AssistantDrawer = lazyWithReload(() =>
  import("@/components/items/assistant/AssistantDrawer").then((m) => ({ default: m.AssistantDrawer })),
);

interface Assistant {
  /**
   * Opens it. With `say`, that is put in the message box for the person to send or change: where
   * something wasn't found, what to add is already written.
   */
  open: (say?: string) => void;
  /** The list whose page is on screen, said by that page for as long as it is. */
  setPageList: (header: HeaderEvent | null) => void;
}

const AssistantContext = createContext<Assistant | null>(null);

/** The assistant, where there is one for this reader; null where there isn't. */
export const useAssistant = (): Assistant | null => useContext(AssistantContext);

export function AssistantProvider({ children }: { children: ReactNode }) {
  const me = useActiveAccountDisplay();
  const [isOpen, setOpen] = useState(false);
  const [pageList, setPageList] = useState<HeaderEvent | null>(null);
  // What it was opened to say. One of these each time it's asked, so the same words asked twice are put again.
  const [say, setSay] = useState<{ text: string } | null>(null);
  // Words waiting for one account are not the next one's to find in its message box.
  const whose = me?.pubkey ?? null;
  const [saidTo, setSaidTo] = useState(whose);
  if (saidTo !== whose) {
    setSaidTo(whose);
    setSay(null);
  }
  // Where it draws itself full size, while its own page is the one on screen.
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const page = useMemo<AssistantPage>(
    () => ({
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
        setOpen(true);
      },
      setPageList,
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
            say={say}
            me={me?.pubkey ?? null}
            slot={slot}
          />
        </Suspense>
      )}
    </AssistantContext.Provider>
  );
}
