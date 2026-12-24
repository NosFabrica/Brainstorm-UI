/**
 * The app's player bar, its code fetched once something first plays: most visits play nothing.
 * It stays from then on, so closing it and playing again is instant. A bar that can't be fetched
 * leaves the music playing without one, and the next play asks again: not lib/lazyWithReload,
 * whose reload would stop the song.
 */
import { useEffect, useState, type ComponentType } from "react";
import { usePlayerState } from "@/lib/audioPlayer";

export function NowPlaying() {
  const { currentId, status } = usePlayerState();
  const [Bar, setBar] = useState<ComponentType | null>(null);
  const starts = !Bar && !!currentId && (status === "loading" || status === "playing");
  useEffect(() => {
    if (!starts) return;
    import("./NowPlayingBar").then(({ NowPlayingBar }) => setBar(() => NowPlayingBar)).catch(() => undefined);
  }, [starts, currentId]);
  return Bar ? <Bar /> : null;
}
