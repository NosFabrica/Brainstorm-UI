/** The acts switched on here (config/featureFlags): what the chat may propose, and a screen offer. */
import { FEATURES } from "@/config/featureFlags";
import { PEOPLE_ACTS, type Does } from "./act";

export const ACTS_ON: readonly Does[] = FEATURES.chatActions
  ? [...PEOPLE_ACTS, ...(FEATURES.reposts ? (["repost"] as const) : []), "react"]
  : [];
