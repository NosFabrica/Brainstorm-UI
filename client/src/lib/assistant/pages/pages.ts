/**
 * The pages capability: taking the person to a page of Brainstorm (`open_page`), one of ./catalog,
 * never a path the model makes up. The page is handed back in the turn's `page`, for the drawer to
 * open beside the chat.
 */
import { SEARCH_TABS } from "@/lib/assistant/search/search";
import type { CapabilityModule, ToolSpec } from "@/lib/assistant/types";
import { ASSISTANT_PAGES, pageFor } from "./catalog";

export const OPEN_PAGE = "open_page";

function openPageTool(): ToolSpec {
  const pages = ASSISTANT_PAGES.map(
    (p) => `- ${p.key}: ${p.name}. ${p.holds}${p.about ? ` (about: ${p.about})` : ""}`,
  ).join("\n");
  return {
    name: OPEN_PAGE,
    description: `Open a page of Brainstorm for the person, beside this chat. The pages, by key, with what is done on each:\n${pages}`,
    inputSchema: {
      type: "object",
      properties: {
        page: { type: "string", enum: ASSISTANT_PAGES.map((p) => p.key), description: "Which page, by its key." },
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
      tools: [openPageTool()],
      rules: [],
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
