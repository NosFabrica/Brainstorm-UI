import { useSyncExternalStore } from "react";

const isDark = () => document.documentElement.classList.contains("dark");

function subscribe(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}

/**
 * Whether the app is in its dark theme right now: the `dark` class on the root, followed
 * as it changes. For what must match the theme but cannot inherit it (a sandboxed frame's
 * own document), and needs no ThemeProvider above it.
 */
export function useRootDark(): boolean {
  return useSyncExternalStore(subscribe, isDark, () => false);
}
