import { describe, expect, it } from "vitest";
import { isPictureBlock, noteStory } from "@/lib/noteStory";

const ev = (content: string, tags: string[][] = []) => ({ content, tags });

describe("noteStory", () => {
  it("reads a bridge's post: headline, link, and the filing line left out", () => {
    const s = noteStory(
      ev(
        "Leo Cardenas Has Died. He Was ‘Mr. Automatic’ as the Reds’ Shortstop.\nhttps://www.nytimes.com/2026/12/11/sports/leo.html?utm_source=flipboard \n\nPosted into Obituaries nostr:nprofile1qy2hwumn8ghj7un9d3shjtnyd968gmewwp6kyqpq9plcv8rakvyvaw3z330s4t7dm4430udjpef753nq9j60j0eku2lqls96ee",
      ),
    );
    expect(s.shape).toBe("link");
    expect(s.headline).toBe("Leo Cardenas Has Died. He Was ‘Mr. Automatic’ as the Reds’ Shortstop.");
    expect(s.host).toBe("nytimes.com");
    expect(s.body).toBe("");
  });

  it("cuts the headline at its hashtags and keeps the picture", () => {
    const s = noteStory(
      ev(
        "Hot Fuzz to return to big screen for 20th anniversary https://www.inbella.com/1794640/hot-fuzz/ #Entertainment #EntertainmentNews #movies\n\nhttps://media.example.com/files/e5c177.jpeg",
      ),
    );
    expect(s.shape).toBe("link");
    expect(s.headline).toBe("Hot Fuzz to return to big screen for 20th anniversary");
    expect(s.url).toBe("https://www.inbella.com/1794640/hot-fuzz/");
    expect(s.images).toEqual(["https://media.example.com/files/e5c177.jpeg"]);
  });

  it("reads a link-first post, its opening after the hashtags as the body", () => {
    const s = noteStory(
      ev(
        "https://www.alojapan.com/1575140/sushi-cakes/ This New Burnaby Restaurant Offers Delicious Sushi Cakes #sushi? Burnaby’s Crystal Mall is home to a plethora of fantastic food spots.",
      ),
    );
    expect(s.headline).toBe("This New Burnaby Restaurant Offers Delicious Sushi Cakes");
    expect(s.body).toBe("Burnaby’s Crystal Mall is home to a plethora of fantastic food spots.");
  });

  it("a bare link has no headline of its own", () => {
    const s = noteStory(ev("https://example.com/post"));
    expect(s.shape).toBe("link");
    expect(s.headline).toBe("");
  });

  it("a long first line is a note that mentions a link", () => {
    const long = "I have been thinking about this for a while and ".repeat(6);
    const s = noteStory(ev(`${long} https://example.com/post`));
    expect(s.shape).toBe("note");
    expect(s.host).toBe("example.com");
  });

  it("a picture with a short caption is a picture post", () => {
    const s = noteStory(ev("Sunday market #foodstr\nhttps://blossom.example/abc.png"));
    expect(s.shape).toBe("picture");
    expect(s.images).toEqual(["https://blossom.example/abc.png"]);
  });

  it("plain words are a note, its trailing hashtags dropped", () => {
    const s = noteStory(ev("Replaced the greenhouse with live piano music.\n\n#farmstr #asknostr"));
    expect(s).toMatchObject({ shape: "note", headline: "Replaced the greenhouse with live piano music.", url: null });
  });
});

describe("isPictureBlock", () => {
  it("needs three bare pictures", () => {
    const pic = noteStory(ev("https://x.example/a.jpg"));
    const note = noteStory(ev("words"));
    expect(isPictureBlock([pic, pic, note])).toBe(false);
    expect(isPictureBlock([pic, pic, pic, note])).toBe(true);
  });
});

describe("noteStory machine tags", () => {
  it("drops what a feed's key:value hashtags leave in the body", () => {
    const s = noteStory(
      ev(
        "Gillian Anderson’s drama hailed https://www.inbella.com/1/x/ #Collection:LatestNews #ContentType:News #ContentId:941db58bC5ea #DisplayType:StandardArticle #IsSyndicated:False #Locale:GB",
      ),
    );
    expect(s.headline).toBe("Gillian Anderson’s drama hailed");
    expect(s.body).toBe("");
  });
});
