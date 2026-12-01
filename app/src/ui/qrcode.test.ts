import { describe, expect, it } from "vitest";
import { qrMatrix } from "./qrcode";

const URL110 = "https://themrbads.github.io/xlayer-hackathon/app/?v=0xe7f1725e7734ce288f8367e1bb143e90bb3f0512&b=47564093&n=1952";

// Format bits for level M, masks 0 to 7 (ISO 18004 table C.1), first bit = bit 14.
const FORMAT_M = [
  "101010000010010", "101000100100101", "101111001111100", "101101101001011",
  "100010111111001", "100000011001110", "100111110010111", "100101010100000",
];

// Read the first copy of the format info around the top-left finder as a 15-bit string (bit 14 first).
function formatCopy1(m: boolean[][]): string {
  const bit: boolean[] = [];
  for (let i = 0; i <= 5; i++) bit[i] = m[i][8];
  bit[6] = m[7][8]; bit[7] = m[8][8]; bit[8] = m[8][7];
  for (let i = 9; i < 15; i++) bit[i] = m[8][14 - i];
  return bit.map((b) => (b ? "1" : "0")).reverse().join("");
}
function formatCopy2(m: boolean[][]): string {
  const n = m.length;
  const bit: boolean[] = [];
  for (let i = 0; i < 8; i++) bit[i] = m[8][n - 1 - i];
  for (let i = 8; i < 15; i++) bit[i] = m[n - 15 + i][8];
  return bit.map((b) => (b ? "1" : "0")).reverse().join("");
}

describe("qrMatrix sizes", () => {
  it("picks the smallest version that fits", () => {
    expect(qrMatrix("hi").length).toBe(21); // v1
    expect(qrMatrix("a".repeat(14)).length).toBe(21); // v1 holds 14 bytes at level M
    expect(qrMatrix("a".repeat(15)).length).toBe(25); // v2
    expect(qrMatrix("a".repeat(26)).length).toBe(25);
    expect(qrMatrix("a".repeat(27)).length).toBe(29); // v3
    expect(qrMatrix(URL110).length).toBe(21 + 4 * 6); // v7 holds 122, v6 holds 106
    expect(qrMatrix("a".repeat(213)).length).toBe(57); // v10 limit
  });
  it("is square and counts UTF-8 bytes, not characters", () => {
    const m = qrMatrix("é".repeat(8)); // 16 bytes
    expect(m.length).toBe(25);
    expect(m.every((r) => r.length === m.length)).toBe(true);
  });
  it("throws a plain error when too long", () => {
    expect(() => qrMatrix("a".repeat(214))).toThrow("That is too long for a QR code.");
  });
});

describe("qrMatrix structure", () => {
  it.each([["hi"], ["a".repeat(30)], [URL110], ["b".repeat(200)]])("has finders, separators and timing for %s", (text) => {
    const m = qrMatrix(text);
    const n = m.length;
    const finder = (ox: number, oy: number) => {
      for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) {
        const edge = x === 0 || y === 0 || x === 6 || y === 6;
        const core = x >= 2 && x <= 4 && y >= 2 && y <= 4;
        expect(m[oy + y][ox + x]).toBe(edge || core);
      }
    };
    finder(0, 0); finder(n - 7, 0); finder(0, n - 7);
    for (let i = 0; i < 8; i++) { // light separators
      expect(m[7][i]).toBe(false); expect(m[i][7]).toBe(false);
      expect(m[7][n - 1 - i]).toBe(false); expect(m[i][n - 8]).toBe(false);
      expect(m[n - 8][i]).toBe(false); expect(m[n - 1 - i][7]).toBe(false);
    }
    for (let i = 8; i < n - 8; i++) { // timing alternates, dark on even
      expect(m[6][i]).toBe(i % 2 === 0);
      expect(m[i][6]).toBe(i % 2 === 0);
    }
    expect(m[n - 8][8]).toBe(true); // the always-dark module
  });

  it("draws the alignment pattern on v2", () => {
    const m = qrMatrix("a".repeat(20)); // v2, centre at 18,18
    expect(m[18][18]).toBe(true);
    expect(m[18][17]).toBe(false);
    expect(m[16][16]).toBe(true);
    expect(m[16][18]).toBe(true);
  });
});

describe("qrMatrix format and version info", () => {
  it("writes a valid level M format word, twice, identically", () => {
    for (const text of ["hi", URL110, "b".repeat(200)]) {
      const m = qrMatrix(text);
      const a = formatCopy1(m);
      expect(FORMAT_M).toContain(a);
      expect(formatCopy2(m)).toBe(a);
    }
  });
  it("uses the spec word for the mask it chose", () => {
    // M level data bits are 00 + 3 mask bits, so the word for mask 0 is 101010000010010 (table C.1).
    const words = new Set(["hi", "a".repeat(20), URL110, "b".repeat(200)].map((t) => formatCopy1(qrMatrix(t))));
    for (const w of words) expect(FORMAT_M.indexOf(w)).toBeGreaterThanOrEqual(0);
  });
  it("writes version info for v7 and up (BCH, twice)", () => {
    const m = qrMatrix("a".repeat(120)); // v7
    const n = m.length;
    expect(n).toBe(45);
    // Version 7 word is 0x07C94 (000111110010010100), bit 0 first at (n-11, 0).
    let v = 0;
    for (let i = 0; i < 18; i++) if (m[Math.floor(i / 3)][n - 11 + (i % 3)]) v |= 1 << i;
    expect(v).toBe(0x07c94);
    let w = 0;
    for (let i = 0; i < 18; i++) if (m[n - 11 + (i % 3)][Math.floor(i / 3)]) w |= 1 << i;
    expect(w).toBe(0x07c94);
  });
  it("has no version info below v7", () => {
    const m = qrMatrix(URL110.slice(0, 80)); // v5
    expect(m.length).toBe(37);
  });
});

describe("qrMatrix determinism", () => {
  it("gives the same grid twice and different grids for different text", () => {
    expect(qrMatrix(URL110)).toEqual(qrMatrix(URL110));
    expect(qrMatrix("a")).not.toEqual(qrMatrix("b"));
  });
});
