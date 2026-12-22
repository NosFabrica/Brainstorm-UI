import { accountKey } from "@/lib/accountStorage";
import type { Printed } from "@/services/printJob";

/**
 * How a paper was made, kept on the device that made it: the Observer site is public and
 * records none of this, and a tab forgets its paper when it closes. "About this edition"
 * (./aboutEdition) says it again when the paper is read back from the site.
 */
type Facts = Pick<Printed, "by" | "people" | "tookMs" | "usage" | "rounds" | "unanswered">;

/** As many papers as the site itself keeps, about. */
const KEPT = 31;

const key = (pubkey: string) => accountKey("frontPage:facts", pubkey);
/** A site gives a paper's time to the second. */
const nameOf = (printedAt: number) => String(Math.floor(printedAt / 1000));

function read(pubkey: string): Record<string, Facts> {
  try {
    const held = JSON.parse(localStorage.getItem(key(pubkey)) ?? "{}") as unknown;
    return held && typeof held === "object" && !Array.isArray(held) ? (held as Record<string, Facts>) : {};
  } catch {
    return {};
  }
}

export function keepFacts(pubkey: string, printedAt: number, facts: Facts) {
  try {
    const all = Object.entries({ ...read(pubkey), [nameOf(printedAt)]: facts });
    const last = all.sort(([a], [b]) => Number(b) - Number(a)).slice(0, KEPT);
    localStorage.setItem(key(pubkey), JSON.stringify(Object.fromEntries(last)));
  } catch {
    // Private window or full storage: that paper says less about itself later.
  }
}

/** The paper, with what this device knows of how it was made. */
export function withFacts(pubkey: string, page: Printed): Printed {
  const known = read(pubkey)[nameOf(page.printedAt)];
  return known && typeof known === "object" ? { ...page, ...known } : page;
}
