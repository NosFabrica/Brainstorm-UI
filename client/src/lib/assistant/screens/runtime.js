/* global self */
/*
 * What a screen's program finds around it, inside its worker (public/screen-frame.html): `nostr`,
 * `show`, `control`, `me`, `now` and `log`. Read as text (`?raw`) and put before the program
 * (./program `sourceOf`), never imported. Nothing here is a guarantee: the frame's policy is what
 * keeps the program in, and the app checks every message it gets (./view, services/assistant/screens).
 */
(() => {
  const post = self.postMessage.bind(self);
  // The frame's policy refuses these already; without them a program fails with a plain word.
  for (const name of ["fetch", "XMLHttpRequest", "WebSocket", "EventSource", "WebTransport", "importScripts", "Worker"])
    try {
      Object.defineProperty(self, name, { value: undefined, configurable: false, writable: false });
    } catch {
      /* a browser that holds on to it: the policy refuses it */
    }

  const waiting = new Map();
  let asked = 0;
  self.onmessage = ({ data }) => {
    const call = waiting.get(data.id);
    if (!call) return;
    waiting.delete(data.id);
    if (data.error) call.reject(new Error(data.error));
    else call.resolve(data.value);
  };
  const ask =
    (name) =>
    (...args) =>
      new Promise((resolve, reject) => {
        const id = ++asked;
        // Where the program asked, which the answer's own stack doesn't say.
        const { stack } = new Error();
        waiting.set(id, { resolve, reject: (error) => reject(Object.assign(error, { stack })) });
        try {
          post({ type: "call", id, name, args });
        } catch (e) {
          waiting.delete(id);
          reject(new Error(`nostr.${name}: ${e.message}`));
        }
      });

  const { me, values } = self.__screen;
  const idOf = (post) => (typeof post === "string" ? post : (post?.id ?? post?.post?.id));
  const keyOf = (person) => (typeof person === "string" ? person : person?.pubkey);
  const text = (value) => (value == null ? "" : String(value));

  // The blocks in the order shown; after a tab, in that tab.
  const blocks = [];
  let into = blocks;
  let tabs = null;
  const list = (items, what) => {
    if (!Array.isArray(items)) throw new Error(`${what} takes a list. Await what you pass it.`);
    return items;
  };
  const show = {
    heading: (words) => void into.push({ type: "heading", text: text(words) }),
    text: (words) => void into.push({ type: "text", text: text(words) }),
    stats: (stats) =>
      void into.push({
        type: "stats",
        items: Array.isArray(stats) ? stats : Object.entries(stats).map(([label, value]) => ({ label, value })),
      }),
    posts: (posts, { note } = {}) =>
      void into.push({
        type: "posts",
        items: list(posts, "show.posts").map((p, i) => ({ id: idOf(p), note: text(note?.(p, i)) })),
      }),
    people: (people, { note } = {}) =>
      void into.push({
        type: "people",
        items: list(people, "show.people").map((p, i) => ({ pubkey: keyOf(p), note: text(note?.(p, i)) })),
      }),
    chart: (title, points, { as } = {}) =>
      void into.push({
        type: "chart",
        title: text(title),
        layout: as === "columns" ? "columns" : "rows",
        points: Array.isArray(points) ? points : Object.entries(points).map(([label, value]) => ({ label, value })),
      }),
    table: (columns, rows) =>
      void into.push({
        type: "table",
        columns: list(columns, "show.table").map(text),
        rows: list(rows, "show.table").map((row) => Object.values(row ?? {}).map(text)),
      }),
    tab: (title) => {
      if (!tabs) {
        tabs = { type: "tabs", tabs: [] };
        blocks.push(tabs);
      }
      into = [];
      tabs.tabs.push({ title: text(title), blocks: into });
    },
  };

  const controls = [];
  /** A value written as words, as a model may ("24", "true"), as the control holds it. */
  const asType = {
    number: (said) => (said.trim() ? Number(said) : said),
    toggle: (said) => ({ true: true, false: false })[said] ?? said,
    choice: (said) => said,
    text: (said) => said,
  };
  /** The value the person set, where it is one this control could have; else the one it starts at. */
  const held = (control, fits) => {
    if (!controls.some((c) => c.name === control.name)) controls.push(control);
    const said = Object.hasOwn(values, control.name) ? values[control.name] : undefined;
    const set = typeof said === "string" ? asType[control.type](said) : said;
    control.value = fits(set) ? set : control.start;
    return control.value;
  };
  const control = {
    number: (name, { label, start = 0, min = 0, max = 100, step = 1 } = {}) =>
      held(
        { type: "number", name: text(name), label: text(label ?? name), start, min, max, step },
        (v) => typeof v === "number" && v >= min && v <= max,
      ),
    choice: (name, { label, options = [], start = options[0] } = {}) =>
      held(
        {
          type: "choice",
          name: text(name),
          label: text(label ?? name),
          options: options.map(text),
          start: text(start),
        },
        (v) => options.map(text).includes(v),
      ),
    toggle: (name, { label, start = false } = {}) =>
      held({ type: "toggle", name: text(name), label: text(label ?? name), start }, (v) => typeof v === "boolean"),
    text: (name, { label, start = "" } = {}) =>
      held({ type: "text", name: text(name), label: text(label ?? name), start }, (v) => typeof v === "string"),
  };

  const log = (...said) =>
    post({ type: "log", text: said.map((s) => (typeof s === "string" ? s : JSON.stringify(s))).join(" ") });

  /** The lines of the whole source an error came through, innermost first, where the browser says. */
  const linesOf = (e) => [...(e?.stack ?? "").matchAll(/blob:[^\s)]*?:(\d+):\d+/g)].map((at) => Number(at[1]));

  Object.assign(self, {
    nostr: Object.freeze(
      Object.fromEntries(["search", "events", "follows", "ranks", "talk", "profiles"].map((name) => [name, ask(name)])),
    ),
    show: Object.freeze(show),
    control: Object.freeze(control),
    me,
    now: Math.floor(Date.now() / 1000),
    log,
    console: Object.freeze({ log, info: log, warn: log, error: log, debug: log }),
    __run: async (program) => {
      try {
        await program();
        post({ type: "done", blocks, controls });
      } catch (e) {
        post({ type: "failed", message: e?.message ? `${e.name}: ${e.message}` : String(e), at: linesOf(e) });
      }
    },
  });
})();
