/**
 * What people tag a profile and its posts with, as its own chunk: the tagging kit, its reads and the
 * pickers, needed on no other page a visit starts on. All of it waits for relays before it shows
 * anything, and the download starts as the profile opens, or as someone reaches for a link to one.
 *
 * Not lib/lazyWithReload: a profile reads without its tags, so they are drawn in a QuietBoundary and
 * failing to fetch them neither reloads the page nor replaces it.
 */
import { lazy } from "react";
import type { Warmable } from "@/lib/warmRoutes";
import { ShareNoteCard } from "./lazyProfileCards";

const load = () => import("./profileTags");

export const ProfileTagChips = lazy(() => load().then((m) => ({ default: m.ProfileTagChips })));
export const LegacyRolePrompt = lazy(() => load().then((m) => ({ default: m.LegacyRolePrompt })));
export const NoteTagsRead = lazy(() => load().then((m) => ({ default: m.NoteTagsRead })));

/** All the code a profile needs beyond what the entry holds. */
export const ProfileCode: Warmable = {
  preload: () => Promise.all([ShareNoteCard.preload(), load().catch(() => undefined)]),
};
