/**
 * Whether the walkthrough control for how verification is shown
 * (components/score/DemoScoreDisplaySwitcher) is on for this device: any page
 * opened with `?demo=display` turns it on, its ✕ off. Apart from the control,
 * so nobody else downloads it.
 */
const DEMO_FLAG = "brainstorm_demo_display";

export function demoDisplayRequested(): boolean {
  try {
    if (new URLSearchParams(window.location.search).get("demo") === "display") {
      localStorage.setItem(DEMO_FLAG, "1");
      return true;
    }
    return localStorage.getItem(DEMO_FLAG) === "1";
  } catch {
    return false;
  }
}

export function forgetDemoDisplay(): void {
  try {
    localStorage.removeItem(DEMO_FLAG);
  } catch {
    /* ignore */
  }
}
