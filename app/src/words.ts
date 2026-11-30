// Turns queued actions and settings into plain sentences.
import { decodeFunctionData, formatUnits } from "viem";
import { vaultAbi } from "./vault";
import type { View } from "./types";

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

/** A queued setting change in plain words, with the value it replaces. `loosens` is true when it gives a thief more room. */
export interface ConfigChange { title: string; old?: string; next?: string; loosens: boolean }
export function describeConfig(data: string, cur: { delay: number; guardian: string; owner: string; cap?: (token: string) => bigint | undefined }, meta: (t: string) => TokenMeta | undefined): ConfigChange {
  try {
    const { functionName, args } = decodeFunctionData({ abi: vaultAbi, data: data as `0x${string}` }) as { functionName: string; args: readonly any[] };
    if (functionName === "setDelay") { const n = Number(args[0]); return { title: "Change how long sends wait", old: wait(cur.delay), next: wait(n), loosens: n < cur.delay }; }
    if (functionName === "setDailyCap") {
      const t = meta(args[0]); const old = cur.cap?.(args[0]);
      return { title: `Change the daily limit for ${t?.symbol ?? "a token"}`, old: old === undefined ? undefined : amountText(old, t), next: amountText(args[1], t), loosens: old === undefined ? true : args[1] > old };
    }
    if (functionName === "setGuardian") return { title: "Change the guardian", old: short(cur.guardian), next: short(args[0]), loosens: true };
    if (functionName === "setOwner") return { title: "Change the owner", old: short(cur.owner), next: short(args[0]), loosens: true };
    if (functionName === "setMaxApprovalDuration") return { title: "Change the longest an approval can last", next: wait(Number(args[0])), loosens: true };
    if (functionName === "setPolicy") return { title: "Change the optional extra rule", loosens: true };
  } catch { /* not one of ours */ }
  return { title: "Change a vault setting", loosens: true };
}

export function describeAction(a: {
  kind: number; token: string; to: string; amount: bigint; duration: bigint; data: string;
}, meta: (t: string) => TokenMeta | undefined, cur?: Parameters<typeof describeConfig>[1]): string {
  if (a.kind === 0) return `Send ${amountText(a.amount, meta(a.token))} to ${short(a.to)}`;
  if (a.kind === 1) {
    return `Let ${short(a.to)} spend up to ${amountText(a.amount, meta(a.token))} for ${wait(Number(a.duration))}`;
  }
  if (cur) { const c = describeConfig(a.data, cur, meta); return c.old && c.next ? `${c.title}: ${c.old} to ${c.next}` : c.title; }
  return "Change a vault setting";
}

/** What a setting change would replace: the vault's values right now. */
export const rulesNow = (v: View) => ({ delay: v.delay, guardian: v.guardian, owner: v.owner, cap: (t: string) => v.tokens[t]?.cap });
