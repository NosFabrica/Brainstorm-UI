import { describe, expect, it } from "vitest";
import { githubHandleOf } from "./githubAccount";

describe("githubHandleOf", () => {
  it("reads a handle however someone writes it", () => {
    expect(githubHandleOf("octocat")).toBe("octocat");
    expect(githubHandleOf("  @octocat ")).toBe("octocat");
    expect(githubHandleOf("https://github.com/octocat")).toBe("octocat");
    expect(githubHandleOf("github.com/octocat/")).toBe("octocat");
    expect(githubHandleOf("http://www.github.com/octocat/Hello-World")).toBe("octocat");
    expect(githubHandleOf("https://github.com/Octo-Cat?tab=repositories")).toBe("Octo-Cat");
  });

  it("leaves alone what isn't a handle or a GitHub address, for GitHub to say it has no such account", () => {
    expect(githubHandleOf("not a handle")).toBe("not a handle");
    expect(githubHandleOf("https://gitlab.com/octocat")).toBe("https://gitlab.com/octocat");
    expect(githubHandleOf("")).toBe("");
  });
});
