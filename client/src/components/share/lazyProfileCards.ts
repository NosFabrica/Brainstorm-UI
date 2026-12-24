/**
 * The cards under a profile (posts, articles, songs, things for sale), as their own chunk. They hold
 * every kind of content a post can carry, a large share of the app's code, and are drawn only once a
 * relay has answered. The top of the profile stays in the entry, so a shared profile opens as fast as
 * ever; the page starts this download as it opens, and the cards are there by the time the posts are.
 */
import { lazyWithReload } from "@/lib/lazyWithReload";

const load = () => import("./profileCards");

export const ShareNoteCard = lazyWithReload(() => load().then((m) => ({ default: m.ShareNoteCard })));
export const EmbeddedArticleCard = lazyWithReload(() => load().then((m) => ({ default: m.EmbeddedArticleCard })));
export const EmbeddedTrackCard = lazyWithReload(() => load().then((m) => ({ default: m.EmbeddedTrackCard })));
export const SellingBlock = lazyWithReload(() => load().then((m) => ({ default: m.SellingBlock })));
export const WavlakeSongCard = lazyWithReload(() => load().then((m) => ({ default: m.WavlakeSongCard })));
export const SuccessorCard = lazyWithReload(() => load().then((m) => ({ default: m.SuccessorCard })));
/** Under the header, not a card: it too shows nothing until its own answer is in. */
export const TrustReviews = lazyWithReload(() => load().then((m) => ({ default: m.TrustReviews })));
