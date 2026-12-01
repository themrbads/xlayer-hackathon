// A small QR code encoder with no dependencies. Byte mode (UTF-8), error correction level M,
// versions 1 to 10 (up to 213 bytes). qrMatrix() returns the module grid, true = dark.
// Follows ISO/IEC 18004: Reed-Solomon over GF(256), interleaved blocks, 8 masks scored by
// the standard penalty rules, BCH-coded format and version information.

// Level M, per version (index 1..10): [EC codewords per block, blocks of the short size, short data size, blocks of the long size].
// A long block holds one more data codeword than a short one.
const BLOCKS: Record<number, [number, number, number, number]> = {
  1: [10, 1, 16, 0], 2: [16, 1, 28, 0], 3: [26, 1, 44, 0], 4: [18, 2, 32, 0], 5: [24, 2, 43, 0],
  6: [16, 4, 27, 0], 7: [18, 4, 31, 0], 8: [22, 2, 38, 2], 9: [22, 3, 36, 2], 10: [26, 4, 43, 1],
};
const ALIGN: Record<number, number[]> = {
  1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34], 7: [6, 22, 38],
  8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50],
};
const MAX_VERSION = 10;
const FORMAT_M = 0; // the two format bits for level M

const dataWords = (v: number) => { const [, a, b, c] = BLOCKS[v]; return a * b + c * (b + 1); };

// ------------------------------------------------------------------ Reed-Solomon over GF(256), poly 0x11D
const EXP = new Array<number>(512);
const LOG = new Array<number>(256);
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x; LOG[x] = i;
  x <<= 1;
  if (x & 0x100) x ^= 0x11d;
}
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
const gmul = (a: number, b: number) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

// Generator polynomial (x - a^0)(x - a^1)...(x - a^(n-1)), highest power first, leading 1 left out.
function generator(n: number): number[] {
  let g = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array<number>(g.length + 1).fill(0);
    for (let j = 0; j < g.length; j++) {
      next[j] ^= g[j];
      next[j + 1] ^= gmul(g[j], EXP[i]);
    }
    g = next;
  }
  return g.slice(1);
}

function remainder(data: number[], n: number): number[] {
  const g = generator(n);
  const r = new Array<number>(n).fill(0);
  for (const d of data) {
    const f = d ^ r.shift()!;
    r.push(0);
    for (let i = 0; i < n; i++) r[i] ^= gmul(g[i], f);
  }
  return r;
}

// ------------------------------------------------------------------ Bits and codewords
function utf8(text: string): number[] {
  return Array.from(new TextEncoder().encode(text));
}

function codewords(bytes: number[], version: number): number[] {
  const bits: number[] = [];
  const push = (val: number, len: number) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  const cap = dataWords(version) * 8;
  push(0b0100, 4);
  push(bytes.length, version >= 10 ? 16 : 8);
  for (const b of bytes) push(b, 8);
  push(0, Math.min(4, cap - bits.length));
  while (bits.length % 8) bits.push(0);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  for (let pad = 0xec; data.length < dataWords(version); pad ^= 0xec ^ 0x11) data.push(pad);

  // Split into blocks, add EC to each, then interleave data and EC codewords.
  const [ecLen, nShort, short, nLong] = BLOCKS[version];
  const blocks: number[][] = [];
  let at = 0;
  for (let i = 0; i < nShort + nLong; i++) {
    const len = i < nShort ? short : short + 1;
    blocks.push(data.slice(at, at + len));
    at += len;
  }
  const ecs = blocks.map((b) => remainder(b, ecLen));
  const out: number[] = [];
  for (let i = 0; i <= short; i++) for (const b of blocks) if (i < b.length) out.push(b[i]);
  for (let i = 0; i < ecLen; i++) for (const e of ecs) out.push(e[i]);
  return out;
}

// ------------------------------------------------------------------ Matrix
const bch = (value: number, poly: number, bitsOfValue: number, total: number) => {
  let rem = value << (total - bitsOfValue);
  const top = total - 1;
  for (let i = top; i >= total - bitsOfValue; i--) if ((rem >>> i) & 1) rem ^= poly << (i - (total - bitsOfValue));
  return (value << (total - bitsOfValue)) | rem;
};
const formatBits = (mask: number) => bch((FORMAT_M << 3) | mask, 0x537, 5, 15) ^ 0x5412;
const versionBits = (v: number) => bch(v, 0x1f25, 6, 18);

const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

function build(version: number, words: number[]): boolean[][] {
  const size = 17 + 4 * version;
  const m: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const fn: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const set = (x: number, y: number, dark: boolean) => { m[y][x] = dark; fn[y][x] = true; };

  // Timing patterns
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  // Finder patterns with their separators
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx, y = cy + dy;
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        set(x, y, d !== 2 && d !== 4);
      }
    }
  }
  // Alignment patterns (skipped where they would hit a finder)
  const pos = ALIGN[version];
  for (let i = 0; i < pos.length; i++) {
    for (let j = 0; j < pos.length; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === pos.length - 1) || (i === pos.length - 1 && j === 0)) continue;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) set(pos[i] + dx, pos[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }
  }
  // Format bits depend on the mask, so they are drawn per mask. Version bits are fixed.
  const drawFormat = (g: boolean[][], mask: number) => {
    const f = formatBits(mask);
    const put = (x: number, y: number, i: number) => { g[y][x] = ((f >>> i) & 1) !== 0; fn[y][x] = true; };
    for (let i = 0; i <= 5; i++) put(8, i, i);
    put(8, 7, 6); put(8, 8, 7); put(7, 8, 8);
    for (let i = 9; i < 15; i++) put(14 - i, 8, i);
    for (let i = 0; i < 8; i++) put(size - 1 - i, 8, i);
    for (let i = 8; i < 15; i++) put(8, size - 15 + i, i);
    set(8, size - 8, true); // the always-dark module
  };
  drawFormat(m, 0);
  if (version >= 7) {
    const v = versionBits(version);
    for (let i = 0; i < 18; i++) {
      const dark = ((v >>> i) & 1) !== 0;
      const a = size - 11 + (i % 3), b = Math.floor(i / 3);
      set(a, b, dark); set(b, a, dark);
    }
  }

  // Data bits in the zigzag order, two columns at a time from the right, skipping column 6.
  const bits: boolean[] = [];
  for (const w of words) for (let i = 7; i >= 0; i--) bits.push(((w >>> i) & 1) !== 0);
  let k = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let n = 0; n < size; n++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const y = ((right + 1) & 2) === 0 ? size - 1 - n : n; // upward in even column pairs
        if (!fn[y][x]) m[y][x] = k < bits.length ? bits[k++] : false;
      }
    }
  }

  // Try every mask and keep the lowest penalty.
  let best: boolean[][] = m, bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const t = m.map((row) => row.slice());
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fn[y][x] && MASKS[mask](x, y)) t[y][x] = !t[y][x];
    drawFormat(t, mask);
    const score = penalty(t);
    if (score < bestScore) { bestScore = score; best = t; }
  }
  return best;
}

function penalty(m: boolean[][]): number {
  const n = m.length;
  let score = 0;
  const line = (get: (i: number) => boolean) => {
    let run = 1;
    for (let i = 1; i < n; i++) {
      if (get(i) === get(i - 1)) run++;
      else { if (run >= 5) score += 3 + run - 5; run = 1; }
    }
    if (run >= 5) score += 3 + run - 5;
    // 1:1:3:1:1 finder-like pattern with four light modules on one side
    for (let i = 0; i + 11 <= n; i++) {
      const a = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0], b = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
      let ma = true, mb = true;
      for (let j = 0; j < 11; j++) {
        const v = get(i + j) ? 1 : 0;
        if (v !== a[j]) ma = false;
        if (v !== b[j]) mb = false;
      }
      if (ma) score += 40;
      if (mb) score += 40;
    }
  };
  for (let y = 0; y < n; y++) line((i) => m[y][i]);
  for (let x = 0; x < n; x++) line((i) => m[i][x]);
  // 2x2 blocks of one colour
  for (let y = 0; y < n - 1; y++) {
    for (let x = 0; x < n - 1; x++) {
      const c = m[y][x];
      if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) score += 3;
    }
  }
  // Dark/light balance, 10 points per started 5% away from 50%
  let dark = 0;
  for (const row of m) for (const c of row) if (c) dark++;
  const total = n * n;
  score += (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
  return score;
}

// ------------------------------------------------------------------ Public
export function qrMatrix(text: string): boolean[][] {
  const bytes = utf8(text);
  for (let v = 1; v <= MAX_VERSION; v++) {
    // 4 mode bits + count bits + 8 per byte must fit in the data capacity.
    const need = 4 + (v >= 10 ? 16 : 8) + bytes.length * 8;
    if (need <= dataWords(v) * 8) return build(v, codewords(bytes, v));
  }
  throw new Error("That is too long for a QR code.");
}
