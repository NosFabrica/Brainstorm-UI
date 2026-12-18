// @vitest-environment node
import { describe, expect, it } from "vitest";
import { articleAttribution } from "./articleAttribution";

describe("articleAttribution", () => {
  it("says how many accounts the reader follows also follow the author, in the singular for one", () => {
    expect(articleAttribution({ trustedFollowerCount: 12 })).toBe("Followed by 12 accounts you trust");
    expect(articleAttribution({ trustedFollowerCount: 1 })).toBe("Followed by 1 account you trust");
  });

  it("claims no count it doesn't have", () => {
    expect(articleAttribution({ trustedFollowerCount: 0 })).toBe("In your extended network");
  });
});
