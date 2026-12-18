// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { clearAccountStorage } from "@/lib/accountStorage";
import { firstRunSeen, markFirstRunSeen } from "./firstRunSeen";

const A = "a".repeat(64);
const B = "b".repeat(64);

describe("whether an account is past the first-run questions, on this device", () => {
  beforeEach(() => localStorage.clear());

  it("is remembered per account", () => {
    expect(firstRunSeen(A)).toBe(false);
    markFirstRunSeen(A);
    expect(firstRunSeen(A)).toBe(true);
    expect(firstRunSeen(B)).toBe(false);
  });

  it("goes with the account when it leaves the device", () => {
    markFirstRunSeen(A);
    clearAccountStorage(A);
    expect(firstRunSeen(A)).toBe(false);
  });
});
