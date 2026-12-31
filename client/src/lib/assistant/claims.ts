/**
 * What a reply says was done, held to what was: a model may write "I've opened that page" and call no
 * tool, and the person is told of a card or a page that isn't there. GetSoundAI's did so in 5 of 45
 * asks for a post and 13 of 60 for a page (2026-12-22), whatever its instructions said.
 *
 * Each capability names the words that say its work was done and the tools that do it (`Capability.claims`).
 * The words are English: a claim in another language is not seen.
 */
export interface Claim {
  said: Pick<RegExp, "test">;
  /** The tools any of which makes it true. */
  by: RegExp;
  /** What wasn't done, as the model is told it. */
  not: string;
  /** What the person reads where the model says it again, and nothing in the conversation makes it so. Without it the reply stands. */
  instead?: string;
}

const I_HAVE = "\\bI(?:['’]ve| have)?(?: just| now| also)? ";

export const DRAFTED: Claim = {
  said: /\bdrafted\b/i,
  // The next part of an article, or other words for a post, are drafted as a change to it.
  by: /^(?:draft_|change_(?:article|post)$|propose_nostr_event$)/,
  not: "nothing was drafted, and there is no card for them to read",
  instead: "I couldn't get that drafted. Try saying what to add another way.",
};
export const OPENED: Claim = {
  said: new RegExp(`${I_HAVE}opened\\b`, "i"),
  by: /^open_/,
  not: "nothing was opened",
  instead: "I couldn't open that page just now. Ask me again, or find it from the menu.",
};
export const CHANGED: Claim = {
  said: new RegExp(`${I_HAVE}(?:changed|switched|turned)\\b`, "i"),
  by: /^change_/,
  not: "no setting was changed",
  instead: "Nothing was changed. Ask me again, or change it in Settings.",
};

export const ACTED: Claim = {
  said: new RegExp(
    `${I_HAVE}(?:proposed\\b|(?:un)?(?:followed|muted)\\b|reported (?:them|him|her|it|that|this|@|the account)|reposted\\b|liked (?:it|that|this|the)\\b|reacted\\b)`,
    "i",
  ),
  by: /^propose_action$/,
  not: "nobody was followed, unfollowed, muted or reported, nothing was reposted or liked, and there is no card for them to press",
  instead: "Nothing was done. Ask me again, saying who or which post you mean.",
};

/** No tool makes it true: an RSVP is the person's own press. */
export const ANSWERED: Claim = {
  said: new RegExp(`${I_HAVE}(?:RSVP(?:['’]?e?d)\\b|marked you (?:as|down)\\b|(?:put|signed) you (?:down|up)\\b)`, "i"),
  by: /^(?!)/,
  not: "nobody was told they're going: only the person's own press on the event's card says it",
  instead: "I can't RSVP for you. Press I'm going or Maybe on the event's card, or on its page.",
};

/** Nor of this: the bookmark is theirs to press. A draft is kept as it is written, so "saved" of one is left be. */
export const SAVED: Claim = {
  said: new RegExp(
    `${I_HAVE}(?:bookmarked\\b|saved (?:it|that|this|them|the (?:article|event|post|recipe|place|book|app|search))\\b(?! as))`,
    "i",
  ),
  by: /^(?:draft_|change_)/,
  not: "nothing was saved: only the person's own press on its bookmark saves a thing",
  instead: "I can't save it for you. Press the bookmark on its card, or under the post.",
};

export const BUILT: Claim = {
  said: new RegExp(`${I_HAVE}(?:built|made|put together|updated)\\b[^.\\n]{0,60}\\bscreen\\b`, "i"),
  by: /^run_screen$/,
  not: "no screen was run, and there is none beside your reply",
  instead: "I couldn't get that screen built. Ask me again, or say another way what it should show.",
};

/** What the model is told of a claim nothing makes true. */
export const correctionOf = (claim: Claim) =>
  `[Brainstorm, not the person: ${claim.not}: you called no tool that does it. If they asked for it, call the tool now. If you spoke of something done earlier, or of nothing, answer them again. Don't mention this note.]`;
