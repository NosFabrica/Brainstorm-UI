import { AddressText } from "@/components/AddressText";
import { shownText } from "@/lib/oauthConsent";

/**
 * What an app says about itself (its name) or an address it registered,
 * printed: isolated in `<bdi>` and without invisible format characters, so a
 * right-to-left override in it can't reverse the sentence it sits in
 * (lib/oauthConsent `shownText`). `address` lets a long host break after a `.`
 * or `/` (AddressText).
 */
export function Claimed({ value, address = false, testId }: { value: string; address?: boolean; testId?: string }) {
  const text = shownText(value);
  return <bdi data-testid={testId}>{address ? <AddressText value={text} /> : text}</bdi>;
}
