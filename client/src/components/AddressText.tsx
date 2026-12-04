import { Fragment } from "react";

/**
 * A host or URI that may be wider than its box (`cursor://anysphere.cursor-retrieval`):
 * it may break after a `.` or `/` before anywhere else, so a phone shows
 * `cursor://anysphere.` / `cursor-retrieval` rather than cutting a word in two.
 * The parent sets the font; pair it with `break-words` so a segment still wider
 * than the box breaks too.
 */
export function AddressText({ value }: { value: string }) {
  const parts = value.split(/(?<=[./])/);
  return (
    <>
      {parts.map((part, i) => (
        <Fragment key={i}>
          {part}
          {i < parts.length - 1 && <wbr />}
        </Fragment>
      ))}
    </>
  );
}
