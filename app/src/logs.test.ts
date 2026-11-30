import { describe, expect, it } from "vitest";
import { LOG_RANGE, readInPieces } from "./logs";

describe("readInPieces", () => {
  it("never asks for more than 100 blocks at once and covers every block once, in order", async () => {
    const asked: [bigint, bigint][] = [];
    const res = await readInPieces(async (a, b) => { asked.push([a, b]); return [a]; }, 1000n, 1349n);
    expect(asked.every(([a, b]) => b - a + 1n <= LOG_RANGE)).toBe(true);
    expect(res).toEqual([1000n, 1100n, 1200n, 1300n]);
    expect(asked.at(-1)).toEqual([1300n, 1349n]);
  });
  it("returns nothing when there are no new blocks", async () => {
    expect(await readInPieces(async () => [1], 50n, 49n)).toEqual([]);
  });
});
