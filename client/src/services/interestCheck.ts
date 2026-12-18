import { onForgetSchedules } from "@/lib/frontPage/heldSchedule";
import { searchWords } from "@/lib/frontPage/interests";
import { siteOf } from "@/lib/frontPage/readerSettings";
import type { InterestCheck } from "@/services/frontPage";

export type { InterestCheck };

/**
 * The answers this session already has, by reader and by the words searched: a name is
 * asked about once, however often the form that holds it is drawn. Only a relay's own
 * answer is kept; a check that couldn't be made is made again. They say what a reader is
 * interested in, so sign-out forgets them with the schedules.
 */
const answers = new Map<string, InterestCheck>();
onForgetSchedules(() => answers.clear());

/**
 * What a print would find for a team or a topic `pubkey` is adding to their paper: posts
 * about it this week from the people they trust (`checkInterest` in services/frontPage, the
 * search a print makes). With `site`, for an outlet: posts linking to that site. One read of the search relay and no model, so it costs the reader
 * nothing. The print engine is loaded when the first name is checked, not with the page.
 */
export async function checkReaderInterest(
  pubkey: string,
  name: string,
  signal?: AbortSignal,
  site?: string,
): Promise<InterestCheck> {
  const words = site === undefined ? searchWords(name) : siteOf(site);
  if (!words) return { state: "unsearchable" };
  const key = site === undefined ? `${pubkey}:${words}` : `${pubkey}:site:${words}`;
  const known = answers.get(key);
  if (known) return known;
  const { checkInterest } = await import("@/services/printEngine");
  const answer = await checkInterest({
    observer: pubkey,
    name,
    ...(site === undefined ? {} : { site: words }),
    signal,
  });
  if (answer.state === "found" || answer.state === "quiet") answers.set(key, answer);
  return answer;
}
