import { useEffect, useState } from "react";
import { offerCornerDock } from "@/lib/bottomChrome";

/**
 * A place in a page's own bar for the button that otherwise floats in the bottom corner (the
 * assistant's). A page that fills the window with something to read puts one in its header:
 * floating, the button stood over the text wherever the reader scrolled. Nothing is drawn
 * here by the page itself, and with no button to dock it takes no room (lib/bottomChrome).
 */
export function CornerDock() {
  const [place, setPlace] = useState<HTMLElement | null>(null);
  useEffect(() => (place ? offerCornerDock(place) : undefined), [place]);
  return <span ref={setPlace} className="contents" data-testid="corner-dock" />;
}
