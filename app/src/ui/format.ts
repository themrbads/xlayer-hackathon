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

/** A clock time in the viewer's own zone: "11:24 AM". */
export function timeOfDay(ts: number): string {
  return new Date(ts * 1000).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/** Seconds as a short phrase: "2 min", "1 hour", "3 days". */
export function span(seconds: number): string {
  if (seconds < 90) return `${Math.max(0, Math.round(seconds))} sec`;
  if (seconds < 5400) return `${Math.round(seconds / 60)} min`;
  if (seconds < 172800) { const h = Math.round(seconds / 3600); return `${h} ${h === 1 ? "hour" : "hours"}`; }
  return `${Math.round(seconds / 86400)} days`;
}
