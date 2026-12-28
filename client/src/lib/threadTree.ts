/**
 * A page's comments as the conversation they are: each under the one it answers. The shapes the
 * thread draws (components/share/ThreadBranch) are cut from the tree here: the reader's trust
 * filter, a signed-out reader's first few, and what sits at one indent.
 */
import { replyRefs, type MinimalEvent } from "@/lib/noteRefs";

export interface ThreadNode {
  event: MinimalEvent;
  /** What answers it, oldest first. */
  replies: ThreadNode[];
  /** It answers a comment nobody could find. */
  lost?: boolean;
  /** Kept only for what is under it: the reader's filter hides its author. */
  hidden?: boolean;
}

/**
 * The comment `event` answers when it isn't among `known`: null for one that answers the page, or
 * the thread's own root (a page's older version has another id), or names the page only in passing.
 */
export function missingParent(event: MinimalEvent, pageId: string, known: { has(id: string): boolean }): string | null {
  const { parentId, rootId, parentAddr } = replyRefs(event);
  if (!parentId || parentId === pageId || parentId === rootId || parentAddr || known.has(parentId)) return null;
  if (event.tags.some((t) => t[0] === "e" && t[1] === pageId && t[3] === "mention")) return null;
  return parentId;
}

/** The comments that answer the page itself, each with what answers it. One whose parent is unknown stands among them. */
export function threadTree(pageId: string, events: MinimalEvent[]): ThreadNode[] {
  const nodes = new Map<string, ThreadNode>();
  for (const event of events) if (event.id !== pageId) nodes.set(event.id, { event, replies: [] });
  const top: ThreadNode[] = [];
  for (const node of [...nodes.values()].sort((a, b) => a.event.created_at - b.event.created_at)) {
    const { parentId } = replyRefs(node.event);
    const parent = parentId && parentId !== node.event.id ? nodes.get(parentId) : undefined;
    if (parent) parent.replies.push(node);
    else {
      if (missingParent(node.event, pageId, nodes)) node.lost = true;
      top.push(node);
    }
  }
  return top;
}

/** Without the ones shown elsewhere on the page; what answers them takes their place. */
export function without(nodes: ThreadNode[], ids: ReadonlySet<string>): ThreadNode[] {
  if (!ids.size) return nodes;
  return nodes.flatMap((node) => {
    const replies = without(node.replies, ids);
    return ids.has(node.event.id) ? replies : [{ ...node, replies }];
  });
}

/** Only what `passes`, and the comments it answers: those stay as `hidden`, so a reply keeps its place. */
export function sieve(nodes: ThreadNode[], passes: (event: MinimalEvent) => boolean): ThreadNode[] {
  return nodes.flatMap((node) => {
    const replies = sieve(node.replies, passes);
    if (passes(node.event)) return [{ ...node, replies }];
    return replies.length ? [{ ...node, replies, hidden: true }] : [];
  });
}

/** The first `most` as they are read, top to bottom; one the filter hides takes no room. */
export function firstOf(nodes: ThreadNode[], most: number): ThreadNode[] {
  let left = most;
  const take = (some: ThreadNode[]): ThreadNode[] =>
    some.flatMap((node) => {
      if (left <= 0) return [];
      if (!node.hidden) left--;
      return [{ ...node, replies: take(node.replies) }];
    });
  return take(nodes);
}

/** Everything in these branches, top to bottom, less what the filter hides. */
export function eventsIn(nodes: ThreadNode[]): MinimalEvent[] {
  return nodes.flatMap((node) => [...(node.hidden ? [] : [node.event]), ...eventsIn(node.replies)]);
}

/**
 * What is drawn at one indent under a comment. Several replies are its `replies`, each with its own
 * further in. A lone reply starts a `chain`: as long as each has a single answer, they follow one
 * another without going further in, so two people talking don't walk off the side of a phone.
 */
export function indentUnder(node: ThreadNode): { items: ThreadNode[]; chain: boolean } {
  if (node.replies.length !== 1) return { items: node.replies, chain: false };
  const items: ThreadNode[] = [];
  for (let at = node; at.replies.length === 1; at = at.replies[0]) items.push(at.replies[0]);
  return { items, chain: true };
}
