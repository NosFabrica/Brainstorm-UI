/**
 * The pages capability: taking the person to a page of Brainstorm (`open_page`), one of ./catalog,
 * never a path the model makes up. The page is handed back in the turn's `page`, for the drawer to
 * open beside the chat.
 */
import { OPENED } from "@/lib/assistant/claims";
import { SEARCH_TABS } from "@/lib/assistant/search/search";
import type { Instruction } from "@/lib/assistant/instructions/format";
import type { CapabilityModule, ToolSpec } from "@/lib/assistant/types";
import { ASSISTANT_PAGES, pageFor, type AssistantPage } from "./catalog";

export const OPEN_PAGE = "open_page";

/**
 * What is done on a page, as an instruction read when asked about: found by what the person says
 * of it, so the tool itself names each page only by where it is.
 */
export function pageInstruction(page: AssistantPage): Instruction {
  return {
    id: `pages.${page.key}`,
    area: "pages",
    summary: page.name,
    tools: [OPEN_PAGE],
    asks: [page.holds],
    load: "asked",
    order: 100,
    owner: "assistant",
    body: `${page.name} (open_page page "${page.key}"${page.about ? `, about: ${page.about}` : ""}): ${page.holds}`,
  };
}

function openPageTool(): ToolSpec {
  const pages = ASSISTANT_PAGES.map((p) => `- ${p.key}: ${p.name}${p.about ? ` (about: ${p.about})` : ""}`).join("\n");
  return {
    name: OPEN_PAGE,
    description: `Open a page of Brainstorm for the person, beside this chat. What is done on each is in Brainstorm's instructions on pages. The pages, by key:\n${pages}`,
    inputSchema: {
      type: "object",
      properties: {
        // Listed above with their names, and not again as an enum: `pageFor` answers a key that is none.
        page: { type: "string", description: "Which page, by its key." },
        about: { type: "string", description: "For a page that needs it: who or what the page is of." },
        tab: {
          type: "string",
          enum: Object.keys(SEARCH_TABS),
          description: "For search: which of its tabs to open it on. all unless they want one kind of thing.",
        },
      },
      required: ["page"],
      additionalProperties: false,
    },
  };
}

export const pages: CapabilityModule = {
  id: "pages",
  open: (deps) => {
    if (!deps.pages) return null;
    let page: { path: string; name: string } | null = null;
    return {
      id: "pages",
      claims: [OPENED],
      tools: [openPageTool()],
      rules: [],
      instructions: ASSISTANT_PAGES.map(pageInstruction),
      run: (call) => {
        const input = call.input as { page?: unknown; about?: unknown; tab?: unknown } | null;
        const found = pageFor(
          typeof input?.page === "string" ? input.page.trim() : "",
          typeof input?.about === "string" ? input.about : undefined,
          typeof input?.tab === "string" ? input.tab.trim() : undefined,
        );
        if ("problem" in found) return { status: "error", message: `${found.problem} Nothing was opened.` };
        page = found;
        return { status: "opened", page: found.name, message: "It opens beside the chat as your reply is shown." };
      },
      ending: () => (page ? `Here's ${page.name}.` : null),
      parts: () => ({ page }),
    };
  },
};
