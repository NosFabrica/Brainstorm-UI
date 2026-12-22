import { describe, expect, it } from "vitest";
import { VOICES, type VoiceId } from "./readerSettings";
import { voiceText } from "./voices";

describe("the voices", () => {
  const spoken = VOICES.filter((voice): voice is Exclude<VoiceId, "plain"> => voice !== "plain");

  it("plain is the floor with nothing added; every other voice has its own text", () => {
    expect(voiceText("plain")).toBe("");
    expect(new Set(spoken.map(voiceText)).size).toBe(spoken.length);
  });

  it.each(spoken)("%s stays short, keeps the floor's own rules and adds no remarks", (voice) => {
    const text = voiceText(voice);
    expect(text.length).toBeLessThan(1000);
    expect(text).not.toMatch(/\u2014/);
    expect(text.endsWith("It adds no remarks.")).toBe(true);
  });
});
