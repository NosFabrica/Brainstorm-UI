/* global self */
/*
 * What a screen's program finds around it, inside its worker (public/screen-frame.html): `nostr`,
 * `show`, `control`, `me`, `now` and `log`. Read as text (`?raw`) and put before the program
 * (./program `sourceOf`), never imported. Nothing here is a guarantee: the frame's policy is what
 * keeps the program in, and the app checks every message it gets (./view, services/assistant/screens).
 */
(() => {
  const tell = self.postMessage.bind(self);
  const { stringify } = JSON;
  const MESSAGE_MOST = 4e6;
  /** What is said to the app: as text, and only so long, as it is the app that has to read it. */
  const post = (message) => {
    const said = stringify(message);
    if (typeof said !== "string" || said.length > MESSAGE_MOST) throw new Error("that is far too much at once.");
    tell(said);
  };
  // The frame's policy refuses these already; without them a program fails with a plain word.
  for (const name of [
    "fetch",
    "XMLHttpRequest",
    "WebSocket",
    "EventSource",
    "WebTransport",
    "importScripts",
    "Worker",
    "postMessage",
  ])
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
          // Posts are known by their ids: the app has the rest.
          const [first, ...rest] = args;
          post({
            type: "call",
            id,
            name,
            args: name === "talk" && Array.isArray(first) ? [first.map(idOf), ...rest] : args,
          });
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
    posts: (posts, { note, offer } = {}) =>
      void into.push({
        type: "posts",
        items: list(posts, "show.posts").map((p, i) => ({ id: idOf(p), note: text(note?.(p, i)) })),
        offer,
      }),
    people: (people, { note, offer } = {}) =>
      void into.push({
        type: "people",
        items: list(people, "show.people").map((p, i) => ({ pubkey: keyOf(p), note: text(note?.(p, i)) })),
        offer,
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

  /** As many controls as a screen has room for, and options as a choice has (./view). */
  const CONTROLS_MOST = 12;
  const OPTIONS_MOST = 20;
  const controls = new Set();
  /** A value written as words, as a model may ("24", "true"), as the control holds it. */
  const asType = {
    number: (said) => (said.trim() ? Number(said) : said),
    toggle: (said) => ({ true: true, false: false })[said] ?? said,
    choice: (said) => said,
    text: (said) => said,
  };
  /**
   * The value the person set, where it is one this control could have; else the one it starts at. The
   * app hears of each control as it is made, so it has them of a program that fails after.
   */
  const held = (control, fits) => {
    const said = Object.hasOwn(values, control.name) ? values[control.name] : undefined;
    const set = typeof said === "string" ? asType[control.type](said) : said;
    control.value = fits(set) ? set : control.start;
    if (!controls.has(control.name)) {
      controls.add(control.name);
      if (controls.size <= CONTROLS_MOST) post({ type: "control", control });
    }
    return control.value;
  };
  const finite = (value, or) => (value !== "" && value != null && Number.isFinite(Number(value)) ? Number(value) : or);
  /** An option as the app shows it (./view `controlsOf`), so what comes back from there is known again. */
  const asOption = (option) => (text(option).length > 60 ? `${text(option).slice(0, 59)}…` : text(option));
  const control = {
    number: (name, { label, start, min, max, step = 1 } = {}) => {
      const from = finite(start, finite(min, 0));
      // A start outside its range widens it: the person has to see the value the program runs with.
      const least = Math.min(finite(min, 0), from);
      const most = Math.max(finite(max, 100), from);
      return held(
        { type: "number", name: text(name), label: text(label ?? name), start: from, min: least, max: most, step },
        (v) => typeof v === "number" && v >= least && v <= most,
      );
    },
    choice: (name, { label, options = [], start } = {}) => {
      const some = list(options, "control.choice").slice(0, OPTIONS_MOST);
      const shown = some.map(asOption);
      const first = shown.includes(asOption(start)) ? asOption(start) : shown[0];
      const picked = held(
        { type: "choice", name: text(name), label: text(label ?? name), options: shown, start: first },
        (v) => shown.includes(asOption(v)),
      );
      // The program's own option, a number where it gave numbers.
      return some[shown.indexOf(asOption(picked))];
    },
    toggle: (name, { label, start } = {}) =>
      held(
        { type: "toggle", name: text(name), label: text(label ?? name), start: Boolean(start) },
        (v) => typeof v === "boolean",
      ),
    text: (name, { label, start = "" } = {}) =>
      held({ type: "text", name: text(name), label: text(label ?? name), start }, (v) => typeof v === "string"),
  };

  const log = (...said) =>
    post({
      type: "log",
      text: said
        .map((s) => (typeof s === "string" ? s : stringify(s)))
        .join(" ")
        .slice(0, 500),
    });

  /** The lines of the whole source an error came through, innermost first, where the browser says. */
  const linesOf = (e) => [...(e?.stack ?? "").matchAll(/blob:[^\s)]*?:(\d+):\d+/g)].map((at) => Number(at[1]));

  Object.assign(self, {
    nostr: Object.freeze(
      Object.fromEntries(
        ["search", "events", "follows", "ranks", "talk", "profiles", "lastPosts"].map((name) => [name, ask(name)]),
      ),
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
        post({ type: "done", blocks });
      } catch (e) {
        post({ type: "failed", message: e?.message ? `${e.name}: ${e.message}` : String(e), at: linesOf(e) });
      }
    },
  });
})();
