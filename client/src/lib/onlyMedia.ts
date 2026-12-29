/**
 * A video or a sound with only its picture and sound left in it, for sending somewhere everyone can open.
 * Phones and cameras write where a file was made in it, each in a way of its own: a tag, a part of the
 * file, or a whole track beside the picture. So nothing is looked for: what is known to be needed to play
 * it stays, everything else is blanked, and a file that can't be read to its end isn't sent at all.
 *
 * MP4 and WebM are blanked in place, as their parts point at each other by where they stand. Pure.
 * What is drawn or said in the video, or hidden in the coded picture itself, is not looked at.
 */

export interface OnlyMedia {
  bytes: Uint8Array;
  /** What it is, by its contents and not its name. */
  type: "video/mp4" | "video/quicktime" | "video/webm" | "audio/mp4" | "audio/webm" | "audio/mpeg" | "audio/wav";
}

/** It cleaned, in the same bytes where it can be; null where it isn't one of these, or can't be told apart. */
export function onlyMedia(bytes: Uint8Array): OnlyMedia | null {
  try {
    const start = latin(bytes, 0, 4);
    if (latin(bytes, 4, 4) === "ftyp") return mp4(bytes);
    if (start === "\x1aE\xdf\xa3") return webm(bytes);
    if (start === "RIFF" && latin(bytes, 8, 4) === "WAVE") return wav(bytes);
    return mp3(bytes);
  } catch (e) {
    if (e instanceof Unreadable) return null;
    throw e;
  }
}

class Unreadable extends Error {}
/** Nothing is guessed at. */
const must = (is: boolean): void => {
  if (!is) throw new Unreadable();
};

const latin = (bytes: Uint8Array, at: number, length: number) =>
  String.fromCharCode(...bytes.subarray(at, at + length));
const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/* MP4 and MOV: boxes, some with boxes in them (ISO 14496-12). */

interface Box {
  type: string;
  start: number;
  /** Where its contents begin. */
  body: number;
  end: number;
}

/** The boxes to keep, and in which of them to look further. A box not named here is blanked. */
const FILE: Keeps = {
  ftyp: 0,
  styp: 0,
  sidx: 0,
  wide: 0,
  mfra: 0,
  mdat: 0,
  moov: {
    mvhd: 0,
    iods: 0,
    mvex: 0,
    trak: {
      tkhd: 0,
      edts: 0,
      tapt: 0,
      mdia: {
        mdhd: 0,
        hdlr: 0,
        elng: 0,
        minf: {
          vmhd: 0,
          smhd: 0,
          gmhd: 0,
          hdlr: 0,
          dinf: 0,
          stbl: Object.fromEntries(
            "stsd stts stss stsh stsc stsz stco co64 ctts cslg sdtp stdp padb sgpd sbgp subs saiz saio"
              .split(" ")
              .map((type) => [type, 0]),
          ),
        },
      },
    },
  },
  moof: {
    mfhd: 0,
    traf: Object.fromEntries("tfhd tfdt trun sdtp sgpd sbgp subs saiz saio senc".split(" ").map((type) => [type, 0])),
  },
};
interface Keeps {
  [type: string]: 0 | Keeps;
}

function boxesIn(bytes: Uint8Array, from: number, to: number): Box[] {
  const view = viewOf(bytes);
  const boxes: Box[] = [];
  for (let start = from; start < to;) {
    must(start + 8 <= to);
    let size = view.getUint32(start);
    let body = start + 8;
    if (size === 1) {
      must(start + 16 <= to);
      size = Number(view.getBigUint64(start + 8));
      body += 8;
    } else if (size === 0) size = to - start;
    const end = start + size;
    must(end >= body && end <= to);
    boxes.push({ type: latin(bytes, start + 4, 4), start, body, end });
    start = end;
  }
  return boxes;
}

const childOf = (bytes: Uint8Array, box: Box, ...path: string[]): Box => {
  const found = path.reduce<Box | undefined>(
    (at, type) => at && boxesIn(bytes, at.body, at.end).find((b) => b.type === type),
    box,
  );
  must(!!found);
  return found!;
};

function blank(bytes: Uint8Array, box: Box): void {
  bytes.set([0x66, 0x72, 0x65, 0x65], box.start + 4); // "free"
  bytes.fill(0, box.body, box.end);
}

function keepOnly(bytes: Uint8Array, from: number, to: number, keeps: Keeps): void {
  for (const box of boxesIn(bytes, from, to)) {
    const kept = Object.prototype.hasOwnProperty.call(keeps, box.type) ? keeps[box.type] : null;
    if (kept === null) blank(bytes, box);
    else if (kept) keepOnly(bytes, box.body, box.end, kept);
  }
}

function mp4(bytes: Uint8Array): OnlyMedia {
  const top = boxesIn(bytes, 0, bytes.length);
  const moov = top.filter((b) => b.type === "moov");
  must(moov.length === 1);
  const inPieces = top.some((b) => b.type === "moof");
  let picture = false;
  let sound = false;
  const used: [number, number][] = [];
  for (const trak of boxesIn(bytes, moov[0].body, moov[0].end).filter((b) => b.type === "trak")) {
    const hdlr = childOf(bytes, trak, "mdia", "hdlr");
    must(hdlr.end - hdlr.body >= 12);
    const handler = latin(bytes, hdlr.body + 8, 4);
    if (handler === "vide" || handler === "soun") {
      if (handler === "vide") picture = true;
      else sound = true;
      if (!inPieces) used.push(...samplesOf(bytes, childOf(bytes, trak, "mdia", "minf", "stbl")));
    } else {
      // In pieces, its samples are among the others with nothing here to say which they are.
      must(!inPieces);
      blank(bytes, trak);
    }
  }
  must(picture || sound);
  const mdats = top.filter((b) => b.type === "mdat");
  if (!inPieces) blankBetween(bytes, mdats, used);
  keepOnly(bytes, 0, bytes.length, FILE);
  const type = !picture ? "audio/mp4" : latin(bytes, 8, 4) === "qt  " ? "video/quicktime" : "video/mp4";
  return { bytes, type };
}

/** Where a track's samples stand in the file, from its tables. */
function samplesOf(bytes: Uint8Array, stbl: Box): [number, number][] {
  const view = viewOf(bytes);
  const boxes = boxesIn(bytes, stbl.body, stbl.end);
  const table = (type: string) => boxes.find((b) => b.type === type);
  const [stsc, stsz, stco, co64] = ["stsc", "stsz", "stco", "co64"].map(table);
  must(!!stsc && !!stsz && !!(stco ?? co64));
  const at = (box: Box, n: number) => {
    must(box.body + 4 * n + 4 <= box.end);
    return view.getUint32(box.body + 4 * n);
  };
  const same = at(stsz!, 1);
  const samples = at(stsz!, 2);
  const chunksIn = stco ?? co64!;
  const chunks = at(chunksIn, 1);
  const runs = at(stsc!, 1);
  must(chunks <= bytes.length && samples <= bytes.length);
  const used: [number, number][] = [];
  let sample = 0;
  for (let chunk = 0, run = 0; chunk < chunks && sample < samples; chunk++) {
    while (run + 1 < runs && at(stsc!, 2 + 3 * (run + 1)) <= chunk + 1) run++;
    const from = stco ? at(stco, 2 + chunk) : at(co64!, 2 + 2 * chunk) * 2 ** 32 + at(co64!, 3 + 2 * chunk);
    let end = from;
    for (let left = at(stsc!, 3 + 3 * run); left > 0 && sample < samples; left--, sample++)
      end += same || at(stsz!, 3 + sample);
    must(end <= bytes.length);
    used.push([from, end]);
  }
  must(sample === samples);
  return used;
}

/** Whatever in `boxes` no track uses. */
function blankBetween(bytes: Uint8Array, boxes: Box[], used: [number, number][]): void {
  used.sort((a, b) => a[0] - b[0]);
  for (const { body, end } of boxes) {
    let at = body;
    for (const [from, to] of used) {
      if (to <= at) continue;
      if (from >= end) break;
      if (from > at) bytes.fill(0, at, from);
      at = Math.max(at, to);
    }
    if (at < end) bytes.fill(0, at, end);
  }
}

/* WebM: elements, each an id, a length and its contents (RFC 8794, RFC 9559). */

const SEGMENT = 0x18538067;
const CLUSTER = 0x1f43b675;
const TRACKS = 0x1654ae6b;
const TRACK = 0xae;
const INFO = 0x1549a966;
const HEAD = 0x1a45dfa3;
const VOID = 0xec;
/** What a whole file is made of, beside its clusters: where things are, and how long it is. */
const KEPT = new Set([HEAD, CLUSTER, 0x114d9b74, 0x1c53bb6b]);
/** Its title, and a track's name. */
const NAMES = new Set([0x7ba9, 0x536e]);
const TRACK_TYPE = 0x83;

function webm(bytes: Uint8Array): OnlyMedia {
  const types: number[] = [];
  /** A number that begins by saying how many bytes it is. */
  const vint = (at: number, most: number, whole: boolean) => {
    must(at < bytes.length);
    const length = Math.clz32(bytes[at]) - 23;
    must(length <= most && at + length <= bytes.length);
    let value = whole ? bytes[at] : bytes[at] & (0xff >> length);
    let ones = (bytes[at] & (0xff >> length)) === 0xff >> length;
    for (let i = 1; i < length; i++) {
      value = value * 256 + bytes[at + i];
      ones &&= bytes[at + i] === 0xff;
    }
    return { length, value, unknown: !whole && ones };
  };
  const clear = (start: number, end: number) => {
    const room = end - start;
    const long = room >= 9;
    bytes.fill(0, start, end);
    bytes[start] = VOID;
    if (long) {
      bytes[start + 1] = 0x01;
      const view = viewOf(bytes);
      view.setUint16(start + 3, Math.floor((room - 9) / 2 ** 32));
      view.setUint32(start + 5, (room - 9) % 2 ** 32);
    } else bytes[start + 1] = 0x80 | (room - 2);
  };
  const read = (from: number, to: number) => {
    for (let start = from; start < to;) {
      const id = vint(start, 4, true);
      const size = vint(start + id.length, 8, false);
      const body = start + id.length + size.length;
      if (id.value === SEGMENT || (id.value === CLUSTER && size.unknown)) {
        // As recorded in a browser, without its length: what is in it is read as what follows it.
        must(size.unknown || body + size.value === to);
        start = body;
        continue;
      }
      const end = body + size.value;
      must(!size.unknown && end <= to);
      if (id.value === TRACK_TYPE && size.value === 1) types.push(bytes[body]);
      if (id.value === TRACKS || id.value === TRACK || id.value === INFO) read(body, end);
      else if (id.value === VOID || NAMES.has(id.value) || (id.length === 4 && !KEPT.has(id.value))) clear(start, end);
      start = end;
    }
  };
  read(0, bytes.length);
  must(types.length > 0 && types.every((type) => type === 1 || type === 2));
  return { bytes, type: types.includes(1) ? "video/webm" : "audio/webm" };
}

/* Sounds. */

function wav(bytes: Uint8Array): OnlyMedia {
  const view = viewOf(bytes);
  const kept: Uint8Array[] = [];
  let heard = false;
  for (let start = 12; start < bytes.length;) {
    must(start + 8 <= bytes.length);
    const id = latin(bytes, start, 4);
    const end = start + 8 + view.getUint32(start + 4, true);
    must(end <= bytes.length);
    // Each stands on an even byte; the last one's odd byte may be left out.
    const next = Math.min(end + (end % 2), bytes.length);
    if (id === "fmt " || id === "fact" || id === "data") kept.push(bytes.subarray(start, next));
    heard ||= id === "data";
    start = next;
  }
  must(heard);
  const made = new Uint8Array(12 + kept.reduce((n, part) => n + part.length, 0));
  made.set(bytes.subarray(0, 12));
  viewOf(made).setUint32(4, made.length - 8, true);
  let at = 12;
  for (const part of kept) {
    made.set(part, at);
    at += part.length;
  }
  return { bytes: made, type: "audio/wav" };
}

function mp3(bytes: Uint8Array): OnlyMedia {
  let start = 0;
  let end = bytes.length;
  while (latin(bytes, start, 3) === "ID3") {
    must(start + 10 <= end);
    const size = bytes.subarray(start + 6, start + 10).reduce((n, byte) => n * 128 + (byte & 127), 0);
    start += 10 + size + (bytes[start + 5] & 0x10 ? 10 : 0);
  }
  if (latin(bytes, end - 128, 3) === "TAG") end -= 128;
  if (latin(bytes, end - 32, 8) === "APETAGEX") {
    const view = viewOf(bytes);
    end -= view.getUint32(end - 20, true) + (view.getUint32(end - 12, true) >>> 31 ? 32 : 0);
  }
  while (start < end && !bytes[start]) start++;
  // A frame's first bytes, of layer 1 to 3.
  must(end - start > 4 && bytes[start] === 0xff && (bytes[start + 1] & 0xe0) === 0xe0 && !!(bytes[start + 1] & 0x06));
  return { bytes: bytes.slice(start, end), type: "audio/mpeg" };
}
