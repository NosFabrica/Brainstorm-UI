/**
 * The Brainstorm Assistant's place in the app: a button on every page that
 * opens a drawer to talk to it (AssistantDrawer). Mounted once at the root
 * (TierThreeProvider), so the conversation goes with the reader from page to
 * page. Light on purpose: for anyone it isn't for yet, nothing more loads.
 *
 * It adds to every list that's on (readyLists), in the one conversation. A
 * list's own page says it's the one on screen (`useAssistant().setPageList`),
 * which the model is told: a thing named there is likelier meant for it.
 *
 * A signed-in admin's for now: nothing of it shows to anyone else, signed in
 * or not.
 */
import { createContext, Suspense, useContext, useMemo, useState, type ReactNode } from "react";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import type { HeaderEvent } from "@/lib/conceptResolution";
import { lazyWithReload } from "@/lib/lazyWithReload";

const AssistantDrawer = lazyWithReload(() =>
  import("@/components/items/assistant/AssistantDrawer").then((m) => ({ default: m.AssistantDrawer })),
);

interface Assistant {
  open: () => void;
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
  const api = useMemo<Assistant>(() => ({ open: () => setOpen(true), setPageList }), []);
  // Signed in, and an admin: nobody else has an assistant yet, and no setting of a browser's says otherwise.
  const mine = !!me?.pubkey && me.isAdmin === true;
  return (
    <AssistantContext.Provider value={mine ? api : null}>
      {children}
      {mine && (
        <Suspense fallback={null}>
          <AssistantDrawer isOpen={isOpen} onOpenChange={setOpen} pageList={pageList} me={me?.pubkey ?? null} />
        </Suspense>
      )}
    </AssistantContext.Provider>
  );
}
