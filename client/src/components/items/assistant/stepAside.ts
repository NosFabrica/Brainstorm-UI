import type { MouseEvent } from "react";

/**
 * For a card in the chat that opens its post's page and stops the click there: heard on its way
 * down, so the drawer steps aside for the page. Not for what opens nothing.
 */
export const steppingAside = (onOpen: (e: MouseEvent) => void) => (e: MouseEvent<HTMLElement>) => {
  // What a card opens over the chat (a sheet to answer it in) is heard here too, and isn't in it.
  const on = e.target as HTMLElement;
  if (!e.currentTarget.contains(on)) return;
  const pressed = on.closest('a[href^="/"], button, video, [data-noopen]');
  if (!pressed || pressed.matches("a:not([data-noopen])")) onOpen(e);
};
