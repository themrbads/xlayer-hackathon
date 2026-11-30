/** 83,421 seconds -> "23:10:21". Used by the hold ring. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${p(h)}:${p(m)}:${p(x)}` : `${p(m)}:${p(x)}`;
}

/** Groups an address in fours so a person can read it piece by piece. */
export function grouped(address: string): string[] {
  const h = address.replace(/^0x/i, "");
  const out: string[] = [];
  for (let i = 0; i < h.length; i += 4) out.push(h.slice(i, i + 4));
  return out;
}
