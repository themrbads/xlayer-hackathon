// Look-alike address check. Poisoning attacks create an address that starts and ends with the same
// characters as one the victim already uses, because wallets and explorers only show the ends.

export type Verdict = "invalid" | "saved" | "lookalike" | "new";

export interface Closest {
  address: string;
  start: number; // characters that match from the front (after 0x)
  end: number;   // characters that match from the back
}

const hex = (a: string) => a.toLowerCase().replace(/^0x/, "");

export const isAddress = (a: string) => /^0x[0-9a-fA-F]{40}$/.test(a.trim());

/** OKX Wallet shows X Layer addresses as "XKO" + the same 40 characters. Turn that (and stray spaces) into the 0x form. */
export const toHexAddress = (a: string) => {
  const t = a.trim();
  return /^xko[0-9a-f]{40}$/i.test(t) ? "0x" + t.slice(3) : t;
};

export function sharedEnds(a: string, b: string): { start: number; end: number } {
  const x = hex(a), y = hex(b);
  let start = 0;
  while (start < x.length && x[start] === y[start]) start++;
  let end = 0;
  while (end < x.length - start && x[x.length - 1 - end] === y[y.length - 1 - end]) end++;
  return { start, end };
}

/** True when two different addresses would look the same in a wallet that shows only the ends. */
export function looksSame(a: string, b: string): boolean {
  if (hex(a) === hex(b)) return false;
  const { start, end } = sharedEnds(a, b);
  return start >= 3 && end >= 3 && start + end >= 7;
}

export function checkAddress(target: string, known: string[]): { verdict: Verdict; closest?: Closest } {
  const t = target.trim();
  if (!isAddress(t)) return { verdict: "invalid" };
  if (known.some((k) => hex(k) === hex(t))) return { verdict: "saved" };
  let best: Closest | undefined;
  for (const k of known) {
    if (!looksSame(t, k)) continue;
    const s = sharedEnds(t, k);
    if (!best || s.start + s.end > best.start + best.end) best = { address: k, ...s };
  }
  return best ? { verdict: "lookalike", closest: best } : { verdict: "new" };
}

/** Marks each character of `a` as same (true) or different (false) from `b`, for side-by-side display. */
export function diffMask(a: string, b: string): boolean[] {
  const x = hex(a), y = hex(b);
  return [...x].map((c, i) => c === y[i]);
}

/** Splits into groups of four so the whole address can be read in chunks. */
export function chunks(a: string): string[] {
  const h = hex(a);
  const out: string[] = [];
  for (let i = 0; i < h.length; i += 4) out.push(h.slice(i, i + 4));
  return out;
}
