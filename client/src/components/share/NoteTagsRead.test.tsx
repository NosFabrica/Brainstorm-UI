import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { Suspense, useState } from "react";
import type { NoteTagsResult } from "@/services/tags";
import { QuietBoundary } from "@/components/QuietBoundary";

const found = new Map([["1", { tags: [{ name: "Trams" }] } as unknown as NoteTagsResult]]);
const asked = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useTags", () => ({ useEventTagsBatch: (ids: string[]) => (asked(ids), { data: found }) }));
import { NoteTagsRead } from "./lazyProfileTags";

const IDS = ["1", "2"];
it("hands the page the tags on all its posts, read together", async () => {
  function Page() {
    const [tags, setTags] = useState<ReadonlyMap<string, NoteTagsResult>>();
    return (
      <QuietBoundary>
        <p>{tags?.get("1")?.tags[0].name ?? "untagged"}</p>
        <Suspense fallback={null}>
          <NoteTagsRead ids={IDS} onTags={setTags} />
        </Suspense>
      </QuietBoundary>
    );
  }
  render(<Page />);
  expect(screen.getByText("untagged")).toBeInTheDocument();
  expect(await screen.findByText("Trams", {}, { timeout: 5000 })).toBeInTheDocument();
  expect(asked).toHaveBeenCalledWith(IDS);
});
