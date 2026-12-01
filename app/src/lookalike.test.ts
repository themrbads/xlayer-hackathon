import { describe, expect, it } from "vitest";
import { checkAddress, chunks, diffMask, looksSame, sharedEnds } from "./lookalike";

const real = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const poisoned = (real.slice(0, 7) + "0".repeat(29) + real.slice(-6)).toLowerCase(); // same first 5 and last 6 characters
const other = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";

describe("look-alike check", () => {
  it("counts matching characters at both ends", () => {
    expect(sharedEnds(real, poisoned)).toEqual({ start: 5, end: 6 });
  });
  it("flags an address that shares the start and end", () => {
    expect(poisoned.length).toBe(42);
    expect(looksSame(real, poisoned)).toBe(true);
    const r = checkAddress(poisoned, [other, real]);
    expect(r.verdict).toBe("lookalike");
    expect(r.closest?.address).toBe(real);
  });
  it("does not flag an unrelated address", () => {
    expect(checkAddress(other, [real]).verdict).toBe("new");
  });
  it("treats the same address in any letter case as saved", () => {
    expect(checkAddress(real.toLowerCase(), [real]).verdict).toBe("saved");
  });
  it("rejects things that are not addresses", () => {
    expect(checkAddress("0x1234", [real]).verdict).toBe("invalid");
    expect(checkAddress("hello", [real]).verdict).toBe("invalid");
  });
  it("needs a real overlap, not one lucky character", () => {
    const a = "0x" + "a1" + "b".repeat(36) + "c2";
    const b = "0x" + "a1" + "d".repeat(36) + "c2";
    expect(looksSame(a, b)).toBe(false);
  });
  it("shows where two addresses differ and reads in groups of four", () => {
    const m = diffMask(real, poisoned);
    expect(m[0]).toBe(true);
    expect(m.includes(false)).toBe(true);
    expect(chunks(real)).toHaveLength(10);
    expect(chunks(real)[0]).toBe("3c44");
  });
});

import { toHexAddress } from "./lookalike";
describe("XKO addresses from OKX Wallet", () => {
  it("turns XKO + 40 characters into the 0x form and leaves everything else alone", () => {
    expect(toHexAddress(" XKOa4a89e3b7b0f8087a3cf595c1f355e0e9b2f2525 ")).toBe("0xa4a89e3b7b0f8087a3cf595c1f355e0e9b2f2525");
    expect(toHexAddress("xkoA4A89E3b7b0F8087a3Cf595c1f355E0e9B2f2525")).toBe("0xA4A89E3b7b0F8087a3Cf595c1f355E0e9B2f2525");
    expect(toHexAddress("0xa4a89e3b7b0f8087a3cf595c1f355e0e9b2f2525")).toBe("0xa4a89e3b7b0f8087a3cf595c1f355e0e9b2f2525");
    expect(toHexAddress("XKO1234")).toBe("XKO1234");
  });
});
