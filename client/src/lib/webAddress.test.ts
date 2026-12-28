import { describe, expect, it } from "vitest";
import { sameAddress, webAddress } from "./webAddress";

describe("webAddress", () => {
  it("is the page's own address: no tracking, no place on the page, no trailing slash on a bare site", () => {
    expect(webAddress("https://paper.example/trams?utm_source=mail&id=7&fbclid=x#comments")).toBe(
      "https://paper.example/trams?id=7",
    );
    expect(webAddress("  https://paper.example/  ")).toBe("https://paper.example");
    expect(webAddress("https://video.example/watch?v=abc&si=track")).toBe("https://video.example/watch?v=abc");
  });

  it("keeps a fragment that is the page itself", () => {
    expect(webAddress("https://app.example/#/trams/28")).toBe("https://app.example/#/trams/28");
  });

  it("reads one typed without https, or in a sentence", () => {
    expect(webAddress("paper.example/trams")).toBe("https://paper.example/trams");
    expect(webAddress("add https://paper.example/trams, please")).toBe("https://paper.example/trams");
  });

  it("is nothing for what isn't an address anyone else could open", () => {
    for (const said of ["the tram story", "", "javascript:alert(1)", "http://localhost:5003/x", "http://192.168.1.4/x"])
      expect(webAddress(said), said).toBeNull();
  });

  it("never carries a name and password", () => {
    expect(webAddress("https://me:secret@paper.example/trams")).toBe("https://paper.example/trams");
  });
});

describe("sameAddress", () => {
  it("is one page however it was written", () => {
    expect(sameAddress("http://www.paper.example/trams/", "https://paper.example/trams?utm_source=x")).toBe(true);
    expect(sameAddress("https://paper.example/trams", "https://paper.example/buses")).toBe(false);
    expect(sameAddress("https://paper.example/Trams", "https://paper.example/trams")).toBe(false);
    expect(sameAddress(null, null)).toBe(false);
  });
});
