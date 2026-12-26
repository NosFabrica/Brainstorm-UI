/**
 * What the roadmap lists as live: things anyone can open today, each with the
 * page it is on. What is still to come lives in lib/plans, where `planned`
 * keeps it out of every "what you get" list. When something there ships, it
 * moves here.
 */
export interface LiveFeature {
  key: string;
  label: string;
  blurb: string;
  href: string;
}

export const LIVE_NOW: readonly LiveFeature[] = [
  {
    key: "content-search",
    label: "Search what people wrote",
    blurb: "Posts, articles and media as well as profiles.",
    href: "/",
  },
  {
    key: "search-ranking",
    label: "Results ranked by the people you trust",
    blurb: "Who your network follows decides what comes first.",
    href: "/how-search-works",
  },
  {
    key: "observer",
    label: "The Observer",
    blurb: "A daily paper written from your own network.",
    href: "/front-page",
  },
  {
    key: "assistant-chat",
    label: "Your Brainstorm Assistant",
    blurb: "Ask it to find, explain or add things for you.",
    href: "/assistant",
  },
  {
    key: "messages",
    label: "Private messages",
    blurb: "Encrypted conversations with the people you know.",
    href: "/messages",
  },
  {
    key: "shop",
    label: "Shop",
    blurb: "Things for sale, with trusted sellers first.",
    href: "/?t=shop",
  },
  {
    key: "music",
    label: "Music",
    blurb: "Play songs right here in Brainstorm.",
    href: "/?t=music",
  },
  {
    key: "places",
    label: "Places",
    blurb: "Find somewhere to eat, drink or visit, on a map.",
    href: "/?t=places",
  },
  {
    key: "passkeys",
    label: "Passkeys",
    blurb: "Sign in with your face, fingerprint or device.",
    href: "/settings?tab=profile",
  },
];
