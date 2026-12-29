/** A video or a sound with nothing left in it but its picture and its sound. */
import { describe, expect, it } from "vitest";
import { onlyMedia } from "./onlyMedia";

const text = (s: string) => new TextEncoder().encode(s);
const join = (...parts: (Uint8Array | string | number[])[]) => {
  const all = parts.map((p) => (typeof p === "string" ? text(p) : new Uint8Array(p)));
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  all.reduce((at, p) => (out.set(p, at), at + p.length), 0);
  return out;
};
const u32 = (...ns: number[]) => ns.flatMap((n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const says = (bytes: Uint8Array) => new TextDecoder("latin1").decode(bytes);
const HERE = "+38.7223-009.1393/";

describe("an MP4 or a MOV", () => {
  const box = (type: string, ...parts: Parameters<typeof join>) => {
    const inside = join(...parts);
    return join(u32(inside.length + 8), type, inside);
  };
  /** A track of `samples`, all in one chunk at `offset`. */
  const track = (handler: string, offset: number, samples: number[], ...more: Uint8Array[]) =>
    box(
      "trak",
      box("tkhd", "track"),
      ...more,
      box(
        "mdia",
        box("mdhd", "time"),
        box("hdlr", u32(0, 0), handler, u32(0, 0, 0)),
        box(
          "minf",
          box(
            "stbl",
            box("stsd", "coded"),
            box("stsc", u32(0, 1, 1, samples.length, 1)),
            box("stsz", u32(0, 0, samples.length, ...samples)),
            box("stco", u32(0, 1, offset)),
          ),
        ),
      ),
    );
  const ftyp = (brand = "isom") => box("ftyp", brand, u32(0));
  const media = join("PICTURE!", "SOUND", "GPS(38.7)", "GPS(38.8)");
  const start = 16 + 8; // after ftyp and mdat's own header

  it("keeps its picture and sound where they were, and loses where it was filmed", () => {
    const file = join(
      ftyp(),
      box("mdat", media),
      box(
        "moov",
        box("mvhd", "movie"),
        track("vide", start, [8]),
        track("soun", start + 8, [5]),
        box("udta", box("cxyz", HERE)),
        box("meta", HERE),
      ),
      box("uuid", `XMP ${HERE}`),
      box("free", HERE),
    );
    const { bytes, type } = onlyMedia(file)!;
    expect(type).toBe("video/mp4");
    expect(bytes.length).toBe(file.length);
    expect(says(bytes)).not.toContain("38.7223");
    expect(says(bytes.slice(start, start + 13))).toBe("PICTURE!SOUND");
    expect(says(bytes)).toContain("mvhdmovie");
  });

  it("loses a track that is neither, and what it holds: some cameras write their GPS as one", () => {
    const moov = box(
      "moov",
      box("mvhd", "movie"),
      track("vide", start, [8]),
      track("sbtl", start + 13, [9, 9]),
      track("soun", start + 8, [5]),
    );
    const { bytes } = onlyMedia(join(ftyp(), box("mdat", media), moov))!;
    expect(says(bytes)).not.toContain("GPS");
    expect(says(bytes)).not.toContain("sbtl");
    expect(says(bytes.slice(start, start + 13))).toBe("PICTURE!SOUND");
  });

  it("loses what is written in a track beside its picture", () => {
    const file = join(
      ftyp("qt  "),
      box("mdat", media.slice(0, 8)),
      box("moov", box("mvhd", "movie"), track("vide", start, [8], box("udta", HERE), box("meta", HERE))),
    );
    const { bytes, type } = onlyMedia(file)!;
    expect(type).toBe("video/quicktime");
    expect(says(bytes)).not.toContain("38.7223");
  });

  it("is a sound where there is no picture in it", () => {
    const file = join(ftyp("M4A "), box("mdat", "SOUND"), box("moov", box("mvhd", "x"), track("soun", start, [5])));
    expect(onlyMedia(file)!.type).toBe("audio/mp4");
  });

  it("is turned down where it can't be read to its end", () => {
    const whole = join(ftyp(), box("mdat", media), box("moov", box("mvhd", "x"), track("vide", start, [8])));
    expect(onlyMedia(whole.slice(0, -5))).toBeNull();
    expect(onlyMedia(join(whole, HERE))).toBeNull();
    expect(onlyMedia(join(ftyp(), box("mdat", media)))).toBeNull();
    // Its sound is said to be past the end of the file.
    const astray = box("moov", box("mvhd", "x"), track("vide", start, [8]), track("soun", 99_999, [9]));
    expect(onlyMedia(join(ftyp(), box("mdat", media), astray))).toBeNull();
  });

  it("is turned down where it is in pieces and one of them isn't picture or sound", () => {
    const pieces = (handler: string) =>
      join(
        ftyp(),
        box("moov", box("mvhd", "x"), track("vide", 0, []), track(handler, 0, [])),
        box("moof", box("mfhd", "x")),
        box("mdat", media),
      );
    expect(onlyMedia(pieces("meta"))).toBeNull();
    expect(onlyMedia(pieces("soun"))!.type).toBe("video/mp4");
  });
});

describe("a WebM", () => {
  const el = (id: number[], ...parts: Parameters<typeof join>) => {
    const inside = join(...parts);
    return join(id, [0x40 | (inside.length >> 8), inside.length & 255], inside);
  };
  const head = el([0x1a, 0x45, 0xdf, 0xa3], "webm");
  const track = (type: number) => el([0xae], [0x83, 0x81, type]);
  const tracks = (...types: number[]) => el([0x16, 0x54, 0xae, 0x6b], ...types.map(track));
  const cluster = el([0x1f, 0x43, 0xb6, 0x75], el([0xa3], "PICTURE"));
  const tags = el([0x12, 0x54, 0xc3, 0x67], `LOCATION ${HERE}`);
  const segment = (...parts: Uint8Array[]) => el([0x18, 0x53, 0x80, 0x67], ...parts);

  it("loses its tags and what is attached to it, and stays as long as it was", () => {
    const attached = el([0x19, 0x41, 0xa4, 0x69], HERE);
    const file = join(head, segment(tracks(1, 2), tags, cluster, attached));
    const { bytes, type } = onlyMedia(file)!;
    expect(type).toBe("video/webm");
    expect(bytes.length).toBe(file.length);
    expect(says(bytes)).not.toContain("38.7223");
    expect(says(bytes)).toContain("PICTURE");
  });

  it("is read where it was recorded in a browser, which never says how long its parts are", () => {
    const open = [0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
    const file = join(
      head,
      join([0x18, 0x53, 0x80, 0x67], open, tracks(2)),
      join([0x1f, 0x43, 0xb6, 0x75], open, el([0xa3], "SOUND")),
      tags,
    );
    const { bytes, type } = onlyMedia(file)!;
    expect(type).toBe("audio/webm");
    expect(says(bytes)).not.toContain("38.7223");
  });

  it("is turned down with a track that is neither picture nor sound, or cut short", () => {
    expect(onlyMedia(join(head, segment(tracks(1, 0x11), cluster)))).toBeNull();
    expect(onlyMedia(join(head, segment(tracks(1), cluster)).slice(0, -3))).toBeNull();
  });
});

describe("a sound", () => {
  it("loses what is written before and after an MP3", () => {
    const id3 = join("ID3", [3, 0, 0, 0, 0, 0, 20], `T ${HERE}`);
    const last = join("TAG", HERE, new Uint8Array(125 - HERE.length));
    const sound = join([0xff, 0xfb, 0x90, 0x00], "SOUND");
    const { bytes, type } = onlyMedia(join(id3, sound, last))!;
    expect(type).toBe("audio/mpeg");
    expect(bytes).toEqual(sound);
    expect(onlyMedia(sound)!.bytes).toEqual(sound);
  });

  it("keeps only the sound of a WAV", () => {
    const chunk = (id: string, s: string) => join(id, [s.length, 0, 0, 0], s, s.length % 2 ? [0] : []);
    const wav = (...parts: Uint8Array[]) => {
      const inside = join("WAVE", ...parts);
      return join("RIFF", [inside.length, 0, 0, 0], inside);
    };
    const { bytes, type } = onlyMedia(wav(chunk("fmt ", "how"), chunk("LIST", HERE), chunk("data", "SOUND")))!;
    expect(type).toBe("audio/wav");
    expect(bytes).toEqual(wav(chunk("fmt ", "how"), chunk("data", "SOUND")));
  });
});

it("is nothing where it isn't any of these", () => {
  expect(onlyMedia(text("Not a film at all, only words."))).toBeNull();
  expect(onlyMedia(new Uint8Array())).toBeNull();
});
