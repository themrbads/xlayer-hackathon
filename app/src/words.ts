// Turns queued actions and settings into plain sentences.
import { formatUnits } from "viem";

export interface TokenMeta { symbol: string; decimals: number }
export const NATIVE = "0x0000000000000000000000000000000000000000";

export const short = (a: string) => a.slice(0, 6) + "…" + a.slice(-4);

export function amountText(amount: bigint, t: TokenMeta | undefined) {
  const d = t?.decimals ?? 18;
  const n = Number(formatUnits(amount, d));
  const txt = n >= 1000 ? n.toLocaleString(undefined, { maximumFractionDigits: 2 }) : String(Number(n.toPrecision(6)));
  return `${txt} ${t?.symbol ?? "tokens"}`;
}

export function when(ts: number) {
  return new Date(ts * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function wait(seconds: number) {
  if (seconds <= 0) return "now";
  if (seconds < 90) return `${seconds} seconds`;
  if (seconds < 5400) return `${Math.round(seconds / 60)} minutes`;
  if (seconds < 172800) return `${Math.round(seconds / 3600)} hours`;
  return `${Math.round(seconds / 86400)} days`;
}

export function describeAction(a: {
  kind: number; token: string; to: string; amount: bigint; duration: bigint; data: string;
}, meta: (t: string) => TokenMeta | undefined): string {
  if (a.kind === 0) return `Send ${amountText(a.amount, meta(a.token))} to ${a.to}`;
  if (a.kind === 1) {
    return `Let ${a.to} spend up to ${amountText(a.amount, meta(a.token))} for ${wait(Number(a.duration))}`;
  }
  return "Change a vault setting (" + a.data.slice(0, 10) + ")";
}
