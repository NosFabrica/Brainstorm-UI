import { expect, it } from "vitest";
import { inTurn } from "./inTurn";

it("runs so many at once, all of them in the end, past one that fails", async () => {
  const turn = inTurn(2);
  let running = 0;
  let most = 0;
  const each = [1, 2, 3, 4, 5].map((n) =>
    turn(async () => {
      most = Math.max(most, ++running);
      await new Promise((r) => setTimeout(r, 1));
      running--;
      if (n === 2) throw new Error("two");
      return n;
    }),
  );
  const settled = await Promise.allSettled(each);
  expect(most).toBe(2);
  expect(settled.map((s) => s.status)).toEqual(["fulfilled", "rejected", "fulfilled", "fulfilled", "fulfilled"]);
});
