/**
 * What the chat that adds to lists is called, wherever it names itself.
 *
 * Not "Assistant". A person's Brainstorm Assistant is the identity Brainstorm holds for them: it
 * signs for itself and can run an AI while they're away. This chat is the other thing: it runs in
 * the person's tab, on their key, and what it drafts they sign. One name for both was the
 * confusion. So it goes by Brainstorm's own name, beside Brainstorm's mark: what it does is said
 * under the name, where it's open. Kept in one place, with the ways in that are worded around it:
 * a different choice is this file.
 */
export const CHAT_NAME = "Brainstorm";

/** The way in from a list's own page, by what its things are called together. */
export const wayInToList = (plural: string): string => `Add to ${plural} with ${CHAT_NAME}`;

/** The way in from where something searched for wasn't found. */
export const wayInFromSearch = (what: string): string => `Add “${what}” to a list with ${CHAT_NAME}`;
