/**
 * The Brainstorm Assistant's place in the app: a button on every page that
 * opens a drawer to talk to it (AssistantDrawer). Mounted once at the root
 * (TierThreeProvider), so the conversation goes with the reader from page to
 * page. Light on purpose: for anyone it isn't for yet, nothing more loads.
 *
 * A list's own page says it's the one on screen (`useAssistant().setPageList`),
 * and the assistant adds there; elsewhere it adds to the list that's on
 * (readyLists `DEFAULT_LIST`).
 *
 * An admin's for now.
 */
import { createContext, Suspense, useContext, useMemo, useState, type ReactNode } from "react";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import type { HeaderEvent } from "@/lib/conceptResolution";
import { lazyWithReload } from "@/lib/lazyWithReload";

const AssistantDrawer = lazyWithReload(() =>
  import("@/components/items/assistant/AssistantDrawer").then((m) => ({ default: m.AssistantDrawer })),
);

/**
 * A development build's way to see the assistant without an admin's session, which a preview has
 * none of: `localStorage.brainstorm_add_by_asking_demo = "1"`. It shows the assistant and no more:
 * publishing still needs an account to sign.
 */
export function assistantDemo(): boolean {
  if (!import.meta.env.DEV) return false;
  try {
    return localStorage.getItem("brainstorm_add_by_asking_demo") === "1";
  } catch {
    return false;
  }
}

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
  const mine = me?.isAdmin === true || assistantDemo();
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
