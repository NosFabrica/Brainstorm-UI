/**
 * The app's player bar, its code fetched once something first plays: most visits play nothing.
 * It stays from then on, so closing it and playing again is instant.
 */
import { Suspense, useState } from "react";
import { usePlayerState } from "@/lib/audioPlayer";
import { lazyWithReload } from "@/lib/lazyWithReload";

const NowPlayingBar = lazyWithReload(() => import("./NowPlayingBar").then((m) => ({ default: m.NowPlayingBar })));

export function NowPlaying() {
  const playing = !!usePlayerState().currentId;
  const [since, setSince] = useState(playing);
  if (playing && !since) setSince(true);
  if (!since) return null;
  return (
    <Suspense fallback={null}>
      <NowPlayingBar />
    </Suspense>
  );
}
