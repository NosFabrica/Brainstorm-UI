/** What the conversation holds of a page a turn opened (lib/assistant/pages). */

/** A page of Brainstorm a turn took the person to (lib/assistant/pages/catalog): its path and its name. */
export type PageEntry = { kind: "page"; path: string; name: string };

export const pageEntries = (page: { path: string; name: string } | null): PageEntry[] =>
  page ? [{ kind: "page", ...page }] : [];

/** A path of this site's own: a page's, never one that leaves it. */
export const ownPath = (path: string) => path.startsWith("/") && !path.startsWith("//") && !path.startsWith("/\\");
