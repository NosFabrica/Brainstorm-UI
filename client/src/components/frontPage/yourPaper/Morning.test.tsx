/**
 * The morning paper: its row, and the screen that sets it. The hook and the service are mocked:
 * what is under test is what the reader is told, when they may change it, and that a save in
 * flight holds until the event it wrote is what the hook shows (hooks/useScheduleEdits).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Newspaper } from "lucide-react";
import type { ObserverSchedule } from "@/hooks/useObserverSchedule";
import { useScheduleEdits } from "@/hooks/useScheduleEdits";
import { browserTimeZone, readTask, type TaskTags } from "@/lib/scheduledTasks";

const update = vi.fn();
vi.mock("@/services/observerSchedule", () => ({ updateObserverSchedule: (c: unknown) => update(c) }));
// The Assistant's own keys, as the AI Model tab's endpoint gives them (hooks/useAssistantAgentKeys).
const assistantKeys = vi.hoisted(() => ({ value: { status: "loading" } as Record<string, unknown> }));
vi.mock("@/hooks/useAssistantAgentKeys", () => ({
  useAssistantAgentKeys: () => ({ reveal: () => {}, reload: () => {}, wrote: () => {}, ...assistantKeys.value }),
}));
// The reader's own NIP-FA list (hooks/useAgentKeys): only whether there is one matters here.
const ownKeys = vi.hoisted(() => ({ value: { status: "none" } as Record<string, unknown> }));
vi.mock("@/hooks/useAgentKeys", () => ({ useAgentKeys: () => ({ reveal: () => {}, ...ownKeys.value }) }));
// What the reader's plan has left of Brainstorm AI (hooks/useAiUsage); null until it is known.
const aiUsage = vi.hoisted(() => ({ value: null as Record<string, unknown> | null }));
vi.mock("@/hooks/useAiUsage", () => ({ useAiUsage: () => ({ usage: aiUsage.value, available: true }) }));
// observer-service's fallback writer, on or off for this deployment (VITE_FEATURE_OBSERVER_FALLBACK).
const features = vi.hoisted(() => ({ observerFallback: false }));
vi.mock("@/config/featureFlags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/config/featureFlags")>()),
  FEATURES: features,
}));

import {
  MorningScreen,
  MorningTrouble,
  missedSays,
  morningSays,
  morningTitle,
  useMorningPaper,
  type ScheduleSites,
} from "./Morning";
import { SettingsList } from "./SettingsList";

const READER = "a".repeat(64);
const ASSISTANT = "b".repeat(64);
const OR = "https://openrouter.ai/api/v1";
const NO_SITES: ScheduleSites = { reader: null, runner: null };
const HOUR = 3_600_000;
const tz = browserTimeZone();
const sec = (ms: number) => Math.floor(ms / 1000);
const refresh = vi.fn();

type Tags = (doc: TaskTags) => TaskTags;
interface Props {
  state: ObserverSchedule;
  assistant?: string | null;
  sites?: ScheduleSites;
  migrate?: Tags;
}
const unsaved = () => {};
/** The one setting, as the page holds it: the row, and its screen. */
function Panel({ state, assistant = null, sites = NO_SITES, migrate }: Props) {
  const edits = useScheduleEdits(state, READER, migrate);
  const paper = useMorningPaper(state, edits.schedule, assistant, sites);
  return (
    <SettingsList
      onUnsaved={unsaved}
      below={<p data-testid="missed">{missedSays(paper)}</p>}
      settings={[
        {
          id: "morning",
          title: morningTitle(paper),
          says: morningSays(paper),
          trouble: <MorningTrouble paper={paper} />,
          icon: Newspaper,
          screen: (place) => (
            <MorningScreen
              paper={paper}
              edits={edits}
              reader={READER}
              assistant={assistant}
              sites={sites}
              place={place}
            />
          ),
        },
      ]}
    />
  );
}

const withDoc = (doc: TaskTags, id = "e1", createdAt = 1000, checkedAt = Date.now()) =>
  ({
    status: "ready",
    doc,
    schedule: readTask(doc),
    eventId: id,
    createdAt,
    reveal: vi.fn(),
    refresh,
    checkedAt,
    runners: doc.public.map((t) => t[1]),
  }) as unknown as ObserverSchedule;
const docOf = (cron: string, extra: string[][] = [], runners: string[] = [], zone = tz): TaskTags => ({
  public: runners.map((r) => ["p", r]),
  private: [["task", "observer"], ["cron", cron, zone, "1"], ...extra],
});
const ready = (cron: string, extra: string[][] = [], id = "e1", createdAt = 1000, checkedAt = Date.now()) =>
  withDoc(docOf(cron, extra), id, createdAt, checkedAt);

const show = (props: Props) => {
  const view = render(<Panel {...props} />);
  return { ...view, now: (next: Partial<Props>) => view.rerender(<Panel {...props} {...next} />) };
};
const row = () => screen.getByTestId("front-page-row-morning");
const open = () => fireEvent.click(row());
const back = () => fireEvent.click(screen.getByRole("button", { name: "Back" }));
const time = () => screen.getByLabelText("What time?") as HTMLInputElement;
const toggle = () => screen.getByRole("switch", { name: "Print a morning paper" });
const printer = (name: "Assistant" | "phone or computer") =>
  screen.getByRole("radio", { name: new RegExp(`^My ${name}`) });
const press = (el: HTMLElement) => act(async () => void fireEvent.click(el));
const save = () => screen.getByRole("button", { name: "Save" });
const edit = (call = 0) => update.mock.calls[call][0] as Tags;
const deferred = () => {
  let resolve: (v: unknown) => void = () => {};
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
};
const agreed = () => localStorage.setItem(`frontPage:observerNotice:${READER}`, "1");

beforeEach(() => {
  update.mockReset().mockResolvedValue({ success: true });
  refresh.mockReset();
  localStorage.clear();
  assistantKeys.value = { status: "loading" };
  ownKeys.value = { status: "none" };
  features.observerFallback = false;
  aiUsage.value = null;
});

describe("saving", () => {
  it("shows the time and days the schedule holds; off, they wait for the switch", async () => {
    const { now } = show({ state: ready("0 6 * * 1-5") });
    expect(row()).toHaveTextContent("Morning paperWeekdays, 6:00 AM");
    open();
    expect(time()).toHaveValue("06:00");
    expect(screen.getByRole("button", { name: "Monday" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Saturday" })).toHaveAttribute("aria-pressed", "false");
    now({ state: ready("0 6 * * 1-5", [["paused"]], "e2", 2000) });
    expect(toggle()).not.toBeChecked();
    expect(time()).toBeDisabled();
  });

  it("keeps the reader's edit when a save fails, and sends the same one again", async () => {
    // A reviewer's repro: the editor re-synced to the schedule as the overlay dropped.
    const out = deferred();
    update.mockReturnValueOnce(out.promise);
    show({ state: ready("0 6 * * *") });
    open();
    fireEvent.change(time(), { target: { value: "07:30" } });
    await press(save());
    expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
    await act(async () => out.resolve({ success: false, error: "Only 1 of your 3 write relays answered." }));
    expect(screen.getByRole("alert")).toHaveTextContent("Not saved: Only 1 of your 3 write relays answered.");
    expect(time()).toHaveValue("07:30");
    await press(save());
    expect(readTask(edit(1)(docOf("0 6 * * *"))).cron).toBe("30 7 * * *");
    expect(row()).toHaveTextContent("7:30 AM");
  });

  it("holds through another device's event landing mid-save: no second save starts", async () => {
    // A reviewer's repro: any change to the hook's doc dropped the overlay and re-enabled the switch.
    const out = deferred();
    update.mockReturnValue(out.promise);
    const { now } = show({ state: ready("0 6 * * *") });
    open();
    await press(toggle());
    expect(toggle()).toBeDisabled();
    expect(toggle()).not.toBeChecked();

    now({ state: ready("0 6 * * *", [["claim", "1794398400", "abc", "Phone"]], "e-claim", 1500) });
    expect(toggle()).toBeDisabled();
    expect(toggle()).not.toBeChecked();
    await press(toggle());
    expect(update).toHaveBeenCalledTimes(1);

    // Written as e2; the overlay waits until the hook shows it.
    await act(async () => out.resolve({ success: true, id: "e2", createdAt: 2000 }));
    expect(toggle()).not.toBeDisabled();
    expect(toggle()).not.toBeChecked();
    now({ state: ready("0 6 * * *", [["paused"]], "e2", 2000) });
    expect(toggle()).not.toBeChecked();
  });

  it("drops the overlay when a newer event than its own arrives", async () => {
    update.mockResolvedValue({ success: true, id: "e2", createdAt: 2000 });
    const { now } = show({ state: ready("0 6 * * *") });
    open();
    await press(toggle());
    // Still the old event: the overlay holds.
    now({ state: ready("0 6 * * *") });
    expect(toggle()).not.toBeChecked();
    // Another device turned it back on after our write.
    now({ state: ready("0 6 * * *", [], "e3", 3000) });
    expect(toggle()).toBeChecked();
  });

  it("puts the switch back, and says why, when it couldn't be saved", async () => {
    update.mockResolvedValue({ success: false, error: "None of your write relays took the change." });
    show({ state: ready("0 6 * * *") });
    open();
    await press(toggle());
    expect(toggle()).toBeChecked();
    expect(screen.getByRole("alert")).toHaveTextContent("Not saved: None of your write relays took the change.");
  });

  it("with no schedule yet, turning it on is every morning at six", async () => {
    show({ state: { status: "none", refresh, checkedAt: null, runners: [] } as unknown as ObserverSchedule });
    expect(row()).toHaveTextContent("Off");
    open();
    await press(toggle());
    const out = readTask(edit()({ public: [], private: [["task", "observer"]] }));
    expect(out).toMatchObject({ cron: "0 6 * * *", tz, enabled: true });
  });

  it("saves an edit made on another clock in the schedule's own zone, which it names", async () => {
    // Tokyo keeps one offset all year: an hour later on this clock is an hour later there.
    const other = tz === "Asia/Tokyo" ? "America/Sao_Paulo" : "Asia/Tokyo";
    const doc = docOf("0 6 * * 1-5", [], [], other);
    show({ state: withDoc(doc) });
    open();
    const note = document.getElementById(time().getAttribute("aria-describedby") ?? "");
    expect(note).toHaveTextContent(/Set on (Tokyo|Sao Paulo) time/);
    const [hh, mm] = time().value.split(":").map(Number);
    fireEvent.change(time(), {
      target: { value: `${String((hh + 1) % 24).padStart(2, "0")}:${String(mm).padStart(2, "0")}` },
    });
    await press(save());
    expect(readTask(edit()(doc))).toMatchObject({ cron: "0 7 * * 1-5", tz: other });
  });

  it("asks for at least a time and a day before it can be saved", () => {
    show({ state: ready("0 6 * * 1") });
    open();
    fireEvent.click(screen.getByRole("button", { name: "Monday" }));
    expect(save()).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Tuesday" }));
    expect(save()).not.toBeDisabled();
    fireEvent.change(time(), { target: { value: "" } });
    expect(save()).toBeDisabled();
  });

  it("migrates the remembered model into an edit that changes something, and only then", async () => {
    agreed();
    const migrate: Tags = (d) => ({ ...d, private: [...d.private, ["param", "model", "m"]] });
    show({ state: ready("0 6 * * *"), assistant: ASSISTANT, migrate });
    open();
    await press(printer("Assistant"));
    await press(save());
    expect(edit()({ public: [], private: [] }).private).toEqual([["param", "model", "m"]]);
    const named: TaskTags = { public: [["p", ASSISTANT]], private: [] };
    expect(edit()(named)).toBe(named);
  });
});

describe("what it says", () => {
  it("says a schedule it can't edit in words, and shows what was written, leaving it be", () => {
    show({ state: ready("0 6,18 * * *") });
    expect(row()).toHaveTextContent("Scheduled paperTwice a day, 6:00 AM and 6:00 PM");
    open();
    expect(screen.queryByLabelText("What time?")).toBeNull();
    expect(screen.getByTestId("front-page-schedule-details")).toHaveTextContent("Another app set these times.");
    expect(screen.getByTestId("front-page-schedule-details")).toHaveTextContent("0 6,18 * * *");
    expect(save()).toBeDisabled();
  });

  it("shows a simple time with a missing or unknown zone read-only, as written, never in the editor", () => {
    for (const [cronTag, zoneNote] of [
      [["cron", "0 6 * * 1-5"], ", with no time zone"],
      [["cron", "0 6 * * 1-5", ""], ", with no time zone"],
      [["cron", "0 6 * * 1-5", "Nowhere/Town"], " in Nowhere/Town, a time zone this app doesn't know"],
      [["cron", "0 6 * * 1-5", "+05:00"], " in +05:00, a time zone this app doesn't know"],
    ] as const) {
      const { unmount } = show({ state: withDoc({ public: [], private: [["task", "observer"], [...cronTag]] }) });
      expect(row()).toHaveTextContent("On a schedule this app can't read");
      open();
      expect(screen.queryByLabelText("What time?")).toBeNull();
      // What was written, so the reader can tell a missing zone from a misspelt one.
      expect(screen.getByTestId("front-page-schedule-details")).toHaveTextContent(`Written as 0 6 * * 1-5${zoneNote}.`);
      unmount();
    }
  });

  it("warns of a missed morning only from what the relays said when last asked, and asks again", () => {
    const now = Date.now();
    // Due at the top of an hour more than three hours ago; last ran a day before that.
    const cron = `0 ${new Date(now - 5 * HOUR).getHours()} * * *`;
    // Ran after yesterday's: fine as of the last ask, missed as of now.
    const ran = ["ran", String(sec(now - 20 * HOUR))];
    const panel = show({ state: ready(cron, [ran], "e1", 1000, now - 10 * HOUR) });
    expect(screen.queryByTestId("front-page-row-missed")).toBeNull();
    expect(refresh).toHaveBeenCalled();
    panel.now({ state: ready(cron, [ran], "e1", 1000, now) });
    expect(screen.getByTestId("front-page-row-missed")).toHaveTextContent(/^Missed /);
    expect(screen.getByTestId("missed")).toHaveTextContent(/didn't print\.$/);
    open();
    expect(screen.getByTestId("front-page-schedule-missed")).toHaveTextContent(/didn't print\.$/);
  });

  it("backs off asking again while the relays don't answer, and asks nothing for a paused schedule (audit, 2026-11-20)", () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
    try {
      const now = Date.now();
      const cron = `0 ${new Date(now - 5 * HOUR).getHours()} * * *`;
      const ran = ["ran", String(sec(now - 20 * HOUR))];
      // The relays never answer: checkedAt stays where it was.
      show({ state: ready(cron, [ran], "e1", 1000, now - 10 * HOUR) });
      expect(refresh).toHaveBeenCalledTimes(1);
      // Twenty minutes of silence: asked again at 1, 2, 4 and 8 minutes after, not every minute.
      for (let m = 0; m < 20; m++) act(() => void vi.advanceTimersByTime(60_000));
      expect(refresh.mock.calls.length).toBeLessThanOrEqual(6);
      expect(refresh.mock.calls.length).toBeGreaterThan(1);
      cleanup();
      refresh.mockReset();
      // Paused: no morning is due, so nothing is missed and nothing is asked.
      show({ state: ready(cron, [ran, ["paused"]], "e1", 1000, now - 10 * HOUR) });
      for (let m = 0; m < 5; m++) act(() => void vi.advanceTimersByTime(60_000));
      expect(refresh).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("hides decorative icons from a screen reader, on the row and the screen", () => {
    const { container } = show({ state: ready("0 6 * * *"), assistant: ASSISTANT });
    const loose = () =>
      [...container.querySelectorAll("svg")]
        .filter((svg) => !svg.closest("[aria-hidden=true]"))
        .map((s) => s.outerHTML);
    expect(loose()).toEqual([]);
    open();
    expect(loose()).toEqual([]);
  });
});

describe("who prints: devices or the Brainstorm Assistant (NIP-FB runner)", () => {
  // These cases read "3 hours ago" against a 06:00 schedule, so the wall clock decides which
  // morning is due. Only Date is frozen (midday, past the morning's grace).
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 12, 13, 0, 0));
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const byRunner = (runners: string[], extra: string[][] = [], cron = "0 6 * * *") =>
    withDoc(docOf(cron, extra, runners));

  it("isn't offered to a reader without an Assistant, who is told what a device needs", () => {
    show({ state: ready("0 6 * * *") });
    open();
    expect(screen.queryByRole("radiogroup", { name: "Who prints it?" })).toBeNull();
    fireEvent.click(screen.getByText("How this works"));
    expect(screen.getByText(/runs the Amethyst app/)).toBeInTheDocument();
  });

  it("is offered with an Assistant, on devices by default, and choosing it names the Assistant", async () => {
    agreed();
    show({ state: ready("0 6 * * *"), assistant: ASSISTANT });
    open();
    expect(printer("phone or computer")).toBeChecked();
    expect(printer("phone or computer")).toHaveTextContent("Needs the Amethyst app");
    expect(printer("Assistant")).toHaveTextContent("Anyone can read these papers.");
    await press(printer("Assistant"));
    // They agreed when they first published: not asked again.
    expect(screen.queryByTestId("front-page-schedule-who-consent")).toBeNull();
    await press(save());
    expect(update).toHaveBeenCalledTimes(1);
    const doc: TaskTags = {
      public: [],
      private: [
        ["task", "observer"],
        ["param", "size", "a3"],
      ],
    };
    expect(edit()(doc)).toEqual({ public: [["p", ASSISTANT]], private: doc.private });
    // A schedule's cron is marked as set now: the mornings before the switch are nobody's.
    const timed = edit()({ public: [], private: [["cron", "0 6 * * *", tz, "1"]] });
    expect(readTask(timed).setAt).toBe(sec(Date.now()));
  });

  it("switching back to devices removes the runner", async () => {
    show({ state: byRunner([ASSISTANT]), assistant: ASSISTANT });
    open();
    expect(printer("Assistant")).toBeChecked();
    await press(printer("phone or computer"));
    await press(save());
    expect(edit()({ public: [["p", ASSISTANT]], private: [] })).toEqual({ public: [], private: [] });
  });

  it("asks first that the Observer is public, when the reader hasn't agreed yet (audit, 2026-11-12)", async () => {
    show({ state: ready("0 6 * * *"), assistant: ASSISTANT });
    open();
    await press(printer("Assistant"));
    expect(screen.getByTestId("front-page-schedule-who-consent")).toHaveTextContent("Anyone can read your Observer");
    expect(save()).toBeDisabled();

    // Not now: nothing is named, and nothing is remembered.
    await press(screen.getByRole("button", { name: "Not now" }));
    expect(screen.queryByTestId("front-page-schedule-who-consent")).toBeNull();
    expect(printer("phone or computer")).toBeChecked();
    expect(save()).toBeDisabled();
    expect(localStorage.getItem(`frontPage:observerNotice:${READER}`)).toBeNull();

    // Yes: the same agreement the publish flow asks for, then the Assistant can be saved.
    await press(printer("Assistant"));
    await press(screen.getByRole("button", { name: "Let it print" }));
    expect(localStorage.getItem(`frontPage:observerNotice:${READER}`)).toBe("1");
    expect(update).not.toHaveBeenCalled();
    await press(save());
    expect(edit()({ public: [], private: [] }).public).toEqual([["p", ASSISTANT]]);
  });

  it("says the Assistant printed last, from the newest printedAt on either site", () => {
    const at = Date.now() - 3 * HOUR;
    show({
      state: byRunner([ASSISTANT]),
      assistant: ASSISTANT,
      sites: {
        reader: [{ day: "2026-01-01", printedAt: sec(at - 48 * HOUR) }],
        runner: [{ day: "x", printedAt: sec(at) }],
      },
    });
    open();
    expect(screen.getByTestId("front-page-schedule-ran")).toHaveTextContent(
      "Last printed by your Assistant, 3 hours ago.",
    );
    expect(screen.queryByTestId("front-page-schedule-missed")).toBeNull();
  });

  it("warns, from both sites, of a morning with no paper, and not before they answered", () => {
    const state = byRunner([ASSISTANT]);
    const { now } = show({ state, assistant: ASSISTANT });
    expect(screen.queryByTestId("front-page-row-missed")).toBeNull();
    open();
    expect(screen.getByTestId("front-page-schedule-ran")).toHaveTextContent("Checking its papers");
    now({ state, sites: { reader: [], runner: [{ day: "x", printedAt: sec(Date.now() - 30 * HOUR) }] } });
    expect(screen.getByTestId("front-page-schedule-missed")).toHaveTextContent(
      "Your Assistant missed this morning's paper.",
    );
    back();
    expect(screen.getByTestId("front-page-row-missed")).toHaveTextContent("Missed this morning");
  });

  it("says so when the Assistant's site couldn't be read, instead of checking forever (audit, 2026-11-12)", () => {
    show({
      state: byRunner([ASSISTANT]),
      assistant: ASSISTANT,
      sites: { reader: [], runner: null, runnerFailed: true },
    });
    open();
    expect(screen.getByTestId("front-page-schedule-ran")).toHaveTextContent("Couldn't check its papers");
  });

  it("names a conflict when two keys are named, and nobody prints", () => {
    show({ state: byRunner([ASSISTANT, "c".repeat(64)]), assistant: ASSISTANT });
    expect(row()).toHaveTextContent("Nobody prints it. Choose who does.");
    open();
    expect(screen.getByTestId("front-page-schedule-conflict")).toHaveTextContent(
      "2 keys are set to print it, so none of them does. Choose one.",
    );
    expect(printer("Assistant")).not.toBeChecked();
    expect(printer("phone or computer")).not.toBeChecked();
  });

  it("names another key when the runner isn't this account's Assistant", () => {
    show({ state: byRunner(["c".repeat(64)]), assistant: ASSISTANT });
    open();
    expect(screen.getByTestId("front-page-schedule-conflict")).toHaveTextContent("Another key is named to print it.");
  });

  describe("what the Assistant writes with", () => {
    const noKey = () => screen.queryByTestId("front-page-schedule-who-no-key");
    const shown = (extra: string[][] = [], runners = [ASSISTANT]) => {
      const view = show({ state: byRunner(runners, extra), assistant: ASSISTANT });
      const onRow = !!screen.queryByTestId("front-page-row-no-key");
      open();
      // The row and the screen say the same.
      expect(onRow).toBe(!!noKey());
      return view;
    };

    it("warns when it doesn't hold the schedule's key, linking to where it's given one (audit, 2026-11-12)", () => {
      const named = [["param", "key", OR, "a3f9"]];
      assistantKeys.value = { status: "ready", keys: [{ key: "sk-or-v1-other-0000", url: OR }] };
      shown(named);
      expect(noKey()).toHaveTextContent("Your Assistant doesn't have this AI key, so it can't write your paper.");
      expect(within(noKey()!).getByRole("link", { name: "Give it one" })).toHaveAttribute(
        "href",
        "/settings?tab=assistants&view=ai",
      );
      cleanup();
      assistantKeys.value = { status: "ready", keys: [{ key: "sk-or-v1-given-a3f9", url: OR }] };
      shown(named);
      expect(noKey()).toBeNull();
      cleanup();
      // A list it couldn't read says nothing.
      assistantKeys.value = { status: "locked" };
      shown(named);
      expect(noKey()).toBeNull();
    });

    it("doesn't look at the Assistant's keys while the devices print", () => {
      assistantKeys.value = { status: "ready", keys: [] };
      shown([], []);
      expect(noKey()).toBeNull();
    });

    it("asks for no key where the service has Brainstorm AI write it", () => {
      features.observerFallback = true;
      assistantKeys.value = { status: "ready", keys: [] };
      shown();
      expect(noKey()).toBeNull();
      cleanup();
      // Named by the schedule, whatever keys anyone holds; matched as the service matches it.
      ownKeys.value = { status: "ready", keys: [{ key: "sk-or-v1-mine-0000", url: OR }] };
      shown([["param", "key", " https://brainstorm.world/ai/ "]]);
      expect(noKey()).toBeNull();
    });

    it("keeps the warning where the service wouldn't fall back", () => {
      assistantKeys.value = { status: "ready", keys: [] };
      // Off for this deployment.
      shown();
      expect(noKey()).toHaveTextContent("doesn't have an AI key");
      expect(screen.queryByRole("button", { name: "Use Brainstorm AI" })).toBeNull();
      cleanup();

      features.observerFallback = true;
      // The schedule names a key: it waits for that one.
      shown([["param", "key", OR, "a3f9"]]);
      expect(noKey()).toHaveTextContent("doesn't have this AI key");
      cleanup();

      // The reader keeps a key list, read or not: it waits for one of those to reach the Assistant.
      for (const status of ["ready", "locked", "unreadable", "failed"]) {
        ownKeys.value = { status, keys: [] };
        shown();
        expect(noKey()).toHaveTextContent("doesn't have an AI key");
        cleanup();
      }
      // Still being looked for: nothing is said.
      ownKeys.value = { status: "loading" };
      shown();
      expect(noKey()).toBeNull();
    });

    it("offers Brainstorm AI where the service won't fall back, naming it in the schedule's key", async () => {
      features.observerFallback = true;
      assistantKeys.value = { status: "ready", keys: [] };
      ownKeys.value = { status: "ready", keys: [] };
      const theirs = [
        ["param", "key", OR, "a3f9"],
        ["param", "model", "gpt"],
      ];
      shown(theirs);
      expect(noKey()).toHaveTextContent("or use Brainstorm AI, included in your plan");
      await press(screen.getByRole("button", { name: "Use Brainstorm AI" }));
      expect(edit()({ public: [], private: theirs }).private).toEqual([
        ["param", "key", "https://brainstorm.world/ai"],
      ]);
    });
  });

  describe("what the reader's plan has left for it", () => {
    const HOUSE = ["param", "key", "https://brainstorm.world/ai"];
    const plan = (usedTokens: number, limitTokens: number | null, resetsAt: string | null = null) => ({
      usedTokens,
      limitTokens,
      resetsAt,
      windowSeconds: 2_592_000,
      policy: "Free",
    });
    const limit = (usage: Record<string, unknown> | null, extra: string[][] = [HOUSE]) => {
      cleanup();
      aiUsage.value = usage;
      show({ state: byRunner([ASSISTANT], extra), assistant: ASSISTANT });
      open();
      return screen.queryByTestId("front-page-schedule-limit");
    };
    beforeEach(() => {
      features.observerFallback = true;
      assistantKeys.value = { status: "ready", keys: [] };
    });

    it("used up: says so, when it can print again, and where to see it, named by the schedule or not", () => {
      const used = plan(200_000, 200_000, "2027-01-09T12:00:00Z");
      for (const extra of [[HOUSE], []]) {
        const said = limit(used, extra);
        expect(said).toHaveTextContent(
          /^You've used the Brainstorm AI in your plan\. It can write your next paper after Jan 9, 2027, .+\. See your usage$/,
        );
        expect(within(said!).getByRole("link")).toHaveAttribute("href", "/settings?tab=billing");
      }
      expect(limit(plan(200_000, 200_000))).toHaveTextContent("It can write your next paper once more is free.");
    });

    it("a plan without it, or nearly used up, says that", () => {
      expect(limit(plan(0, 0))).toHaveTextContent("Your plan doesn't include Brainstorm AI");
      expect(limit(plan(170_000, 200_000))).toHaveTextContent("so your next paper may not print.");
    });

    it("says nothing with enough left, with usage unknown, while paused, or where another key writes it", () => {
      for (const usage of [null, plan(10_000, 200_000), plan(900_000, null)]) expect(limit(usage)).toBeNull();
      const used = plan(200_000, 200_000);
      expect(limit(used, [HOUSE, ["paused"]])).toBeNull();
      assistantKeys.value = { status: "ready", keys: [{ key: "sk-or-v1-given-a3f9", url: OR }] };
      expect(limit(used, [["param", "key", OR, "a3f9"]])).toBeNull();
    });
  });
});
