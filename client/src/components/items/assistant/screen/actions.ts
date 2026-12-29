/**
 * What can be done with what is on the person's screen (lib/assistant/screen), as the chat offers it:
 * something said for them, words started in the message box, a post answered or quoted, or a thing
 * added to the list whose page it is.
 */
import {
  AtSign,
  CalendarDays,
  Filter,
  ListChecks,
  ListPlus,
  ListTree,
  MessageCircle,
  MessagesSquare,
  PenLine,
  Scissors,
  SpellCheck,
  Type,
  Quote,
  Reply,
  ScrollText,
  Search,
  Lightbulb,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { answerWays, isReplyTo, type AnswerAs } from "@/lib/answerWays";
import type { OnScreen } from "@/lib/assistant/screen/screen";
import type { PostOn } from "@/lib/postTemplate";
import { readsAsArticle } from "@/lib/shareId";

export interface ScreenAction {
  /** What it does, in the button's own words. */
  label: string;
  /** Said under it, where there is room to. */
  hint: string;
  icon: LucideIcon;
  does:
    /** Said for the person, in these words, at the press. */
    | { says: string }
    /** Put in the message box for them to finish, with the skill it is for (its name in the / menu). */
    | { starts: string; skill?: string }
    | { answers: PostOn; as: AnswerAs }
    | { adds: true };
}

function onPost(on: PostOn, answered: boolean): ScreenAction[] {
  const { event } = on;
  const article = readsAsArticle(event);
  const answers = answerWays(event).map((as): ScreenAction => {
    const does = { answers: on, as };
    if (as === "quote") return { label: "Quote", hint: "Share it with your own words", icon: Quote, does };
    return isReplyTo(event)
      ? { label: "Reply", hint: `Answer ${on.author}`, icon: Reply, does }
      : { label: "Comment", hint: "Say what you think of it", icon: MessageCircle, does };
  });
  if (article)
    return [
      { label: "Summarize", hint: "The main points", icon: ScrollText, does: { says: "Summarize this article" } },
      ...answers,
    ];
  return [
    ...(answered
      ? [
          {
            label: "Catch me up",
            hint: "Who said what in the replies",
            icon: MessagesSquare,
            does: { says: "Catch me up on this conversation" },
          },
        ]
      : []),
    ...answers,
    { label: "Explain this", hint: "What it means", icon: Lightbulb, does: { says: "Explain this post" } },
  ];
}

const SPELLING = (what: string): ScreenAction => ({
  label: "Check the spelling",
  hint: "Only the mistakes",
  icon: SpellCheck,
  does: { says: `Fix the spelling and grammar in this ${what}, and change nothing else` },
});

function onMaking(what: "event" | "poll", begun: boolean): ScreenAction[] {
  if (what === "event")
    return begun
      ? [
          {
            label: "Write about it",
            hint: "Say what people should know",
            icon: PenLine,
            does: { starts: "Write what this event is about: " },
          },
          {
            label: "A better title",
            hint: "Shown for you to use or not",
            icon: Type,
            does: { says: "Suggest a better title for this event" },
          },
          SPELLING(what),
        ]
      : [
          {
            label: "Fill it in for me",
            hint: "Say what, when and where",
            icon: CalendarDays,
            does: { starts: "Make an event for ", skill: "event" },
          },
        ];
  return begun
    ? [
        {
          label: "Suggest answers",
          hint: "Shown for you to use or not",
          icon: Lightbulb,
          does: { says: "Suggest answers for this poll" },
        },
        {
          label: "A fairer question",
          hint: "One that doesn't lean",
          icon: Type,
          does: { says: "Suggest a clearer, fairer way to ask this poll's question" },
        },
        SPELLING(what),
      ]
    : [
        {
          label: "Write it for me",
          hint: "Say what you want to know",
          icon: ListChecks,
          does: { starts: "Make a poll asking ", skill: "poll" },
        },
      ];
}

/** `answered`: whether a post on screen has replies to be caught up on. */
export function screenActions(on: OnScreen, answered: boolean): ScreenAction[] {
  switch (on.kind) {
    case "post":
      return onPost(on.on, answered);
    case "person":
      return [
        {
          label: "What do they post about?",
          hint: "From their latest posts",
          icon: UserRound,
          does: { says: "What does this person post about?" },
        },
        {
          label: "Write a post mentioning them",
          hint: `Naming ${on.name}`,
          icon: AtSign,
          does: { skill: "post", starts: `Mention ${on.name}: ` },
        },
      ];
    case "topic":
      return [
        {
          label: "What's being said?",
          hint: `The latest on #${on.tag}`,
          icon: MessagesSquare,
          does: { says: "What's being said about this topic?" },
        },
        {
          label: "Write a post on this topic",
          hint: `Tagged #${on.tag}`,
          icon: PenLine,
          does: { skill: "post", starts: `#${on.tag} ` },
        },
      ];
    case "search":
      return [
        {
          label: "Sum up these results",
          hint: "The main points from all of them",
          icon: ScrollText,
          does: { says: "Sum up these results" },
        },
        {
          label: "Narrow it down",
          hint: "By date, person or kind",
          icon: Filter,
          does: { starts: "Narrow these results to " },
        },
        { label: "Search something else", hint: "In plain words", icon: Search, does: { skill: "search", starts: "" } },
      ];
    case "list":
      return [
        { label: "Add to this list", hint: "Say what to add", icon: ListPlus, does: { adds: true } },
        {
          label: "What's on it?",
          hint: "The items added so far",
          icon: ListTree,
          does: { says: "What's on this list?" },
        },
      ];
    case "draft":
      if (!on.begun)
        return [
          {
            label: "Help me start",
            hint: "Say what it's about and get a draft",
            icon: PenLine,
            does: { starts: "Write a post that says " },
          },
          {
            label: "Find something to say",
            hint: "Name a subject and get three ideas",
            icon: Lightbulb,
            does: { starts: "Give me three ideas for a post about " },
          },
        ];
      return on.posts > 1
        ? [
            {
              label: "A better first post",
              hint: "Three to pick from",
              icon: Type,
              does: { says: "Suggest three other ways to say the first post" },
            },
            {
              label: "Tighten it",
              hint: "The same thread, shorter",
              icon: Scissors,
              does: { says: "Make this thread shorter, with the same points" },
            },
            {
              label: "Check the spelling",
              hint: "Only the mistakes",
              icon: SpellCheck,
              does: { says: "Fix the spelling and grammar in this thread, and change nothing else" },
            },
          ]
        : [
            {
              label: "Other ways to say it",
              hint: "Three to pick from",
              icon: Type,
              does: { says: "Suggest three other ways to say this post" },
            },
            {
              label: "Make it shorter",
              hint: "The same point, fewer words",
              icon: Scissors,
              does: { says: "Make this post shorter" },
            },
            {
              label: "Check the spelling",
              hint: "Only the mistakes",
              icon: SpellCheck,
              does: { says: "Fix the spelling and grammar in this post, and change nothing else" },
            },
            // Words with photos, a video or audio are one text.
            ...(on.as
              ? []
              : [
                  {
                    label: "Make it a thread",
                    hint: "Split over a few posts",
                    icon: ListTree,
                    does: { says: "Turn this post into a thread" },
                  },
                ]),
          ];
    case "making":
      return onMaking(on.what, on.begun);
    case "article":
      return on.begun
        ? [
            {
              label: "Draft the next section",
              hint: "Appears in the article for you to accept",
              icon: PenLine,
              does: { says: "Draft the next section" },
            },
            {
              label: "Tighten a paragraph",
              hint: "Picks the one that needs it most",
              icon: Scissors,
              does: { says: "Tighten the paragraph that needs it most" },
            },
            { label: "Other titles", hint: "Three to pick from", icon: Type, does: { says: "Suggest other titles" } },
          ]
        : [
            {
              label: "Find an angle",
              hint: "Name a subject and get three ideas",
              icon: Lightbulb,
              does: { starts: "Give me three angles for an article about " },
            },
            {
              label: "Start from a draft",
              hint: "Say what the article should cover",
              icon: PenLine,
              does: { starts: "Draft an article that says " },
            },
          ];
  }
}
