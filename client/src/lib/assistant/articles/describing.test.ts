/** Words for a photo from the person's own AI model, by the skill for it. */
import { describe, expect, it, vi } from "vitest";
import { describePhoto } from "./describing";

const photo = "data:image/jpeg;base64,AAAA";
const saying = (text: string | null) => vi.fn().mockResolvedValue({ text, toolCalls: [] });

describe("a description for a photo", () => {
  it("is asked for with the photo, the article it is in and the line under it", async () => {
    const model = saying(' "A yellow tram climbs a steep street at night." ');
    const ask = { photo, title: "Night trams", caption: "The last one" };
    expect(await describePhoto(model, ask)).toEqual({ text: "A yellow tram climbs a steep street at night." });
    const [{ system, messages, tools }] = model.mock.calls[0];
    expect(system).toContain("read aloud to people who can't see it");
    expect(messages).toHaveLength(1);
    expect(messages[0].photo).toBe(photo);
    expect(messages[0].text).toContain("Night trams");
    expect(messages[0].text).toContain("The last one");
    expect(tools).toEqual([]);
  });
  it("isn't made up by a model that can't see", async () => {
    const blind = "Your AI model can't look at photos. Write what it shows yourself.";
    await expect(describePhoto(saying("NO PHOTO"), { photo })).rejects.toThrow(blind);
    await expect(describePhoto(saying("no photo."), { photo })).rejects.toThrow(blind);
    await expect(describePhoto(saying(""), { photo })).rejects.toThrow(
      "Your AI model didn't write anything. Try again.",
    );
  });
  it("is one line", async () => {
    expect(await describePhoto(saying("A tram.\n\nAt night."), { photo })).toEqual({ text: "A tram. At night." });
  });
});
