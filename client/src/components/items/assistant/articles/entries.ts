/** What the conversation holds of an article a turn planned, drafted or suggested changes to. Its words are in the drafts (lib/articles/drafts). */
import type { ArticleMade, ArticlePlan } from "@/lib/assistant/articles/articles";

export type ArticleEntry = { kind: "article" } & ArticleMade;
export type PlanEntry = { kind: "plan"; plan: ArticlePlan };

export const articleEntries = (made: ArticleMade[], plans: ArticlePlan[]): (ArticleEntry | PlanEntry)[] => [
  ...made.map((m): ArticleEntry => ({ kind: "article", ...m })),
  ...plans.map((plan): PlanEntry => ({ kind: "plan", plan })),
];
