// Turns wallet and contract errors into sentences a person can act on.
import { decodeErrorResult } from "viem";
import { vaultAbi } from "./vault";

const byName: Record<string, string> = {
  NotOwner: "Only the owner key can do that.",
  NotKey: "Only the owner or the guardian can do that.",
  NotGuardian: "Only the guardian key can do that.",
  NotSelf: "That change has to go through the waiting line.",
  IsFrozen: "The vault is frozen, so nothing can move. Both keys must unfreeze it first.",
  NotFrozen: "The vault is not frozen, so there is nothing to unfreeze.",
  UnlimitedApproval: "Unlimited approvals are refused. Pick a number.",
  BadParams: "Some of the details are not allowed. Check the addresses and numbers.",
  TooEarly: "It is not ready yet. The waiting time has not ended.",
  Expired: "This waited too long and has expired. Queue it again.",
  NotPending: "This is no longer waiting. It may already be done or cancelled.",
  NoSuchAction: "That item is not in this vault's waiting list.",
  Held: "This send is held because the address looks like one you know. Only the guardian can release it.",
  TooMany: "The list is full. Remove a saved address first.",
  AlreadySaved: "That address is already saved.",
  NotSaved: "That address is not saved, so there is nothing to remove.",
  NoApproval: "There is no approval for that app to remove.",
  NotExpired: "That approval has not run out yet. Either key can revoke it now instead.",
  TransferFailed: "The token refused the transfer. Check the token and the amount.",
  Reentrant: "The vault refused a call made from inside another call.",
};

/** Contract error name, from viem's decoded error or from raw revert data in the message. */
function errorName(e: any, text: string): string | undefined {
  for (let n = e, i = 0; i < 8 && n; i++, n = n.cause) {
    const name = n?.data?.errorName ?? n?.errorName;
    if (name) return name;
    const raw = typeof n?.data === "string" ? n.data : typeof n?.data?.data === "string" ? n.data.data : undefined;
    if (raw && /^0x[0-9a-f]{8}/i.test(raw)) { try { return decodeErrorResult({ abi: vaultAbi, data: raw as `0x${string}` }).errorName; } catch { /* not ours */ } }
  }
  for (const m of text.matchAll(/0x[0-9a-fA-F]{8}\b/g)) {
    try { return decodeErrorResult({ abi: vaultAbi, data: m[0] as `0x${string}` }).errorName; } catch { /* not ours */ }
  }
  return Object.keys(byName).find((k) => new RegExp(`\\b${k}\\b`).test(text));
}

const codeOf = (e: any) => { for (let n = e, i = 0; i < 8 && n; i++, n = n.cause) if (typeof n?.code === "number") return n.code; };

export type Reason = "rejected" | "gas" | "network" | "nowallet" | "pending" | "unauthorized" | "contract" | "other";

/** The kind of failure, so the caller can pick a tone (a cancel in the wallet is not an alarm). */
export function reason(e: any): Reason {
  const text = String(e?.shortMessage ?? e?.message ?? e) + " " + String(e?.details ?? "");
  const code = codeOf(e);
  if (code === 4001 || /user (rejected|denied|cancel)|rejected the request|request rejected|user canceled/i.test(text)) return "rejected";
  if (code === -32002 || /already pending|request already/i.test(text)) return "pending";
  if (code === 4100 || /not been authorized|unauthorized/i.test(text)) return "unauthorized";
  if (/does not match the target chain|chain mismatch|wrong network|ChainMismatch/i.test(text) || e?.name === "ChainMismatchError") return "network";
  if (/insufficient funds|gas required exceeds|intrinsic gas too low|exceeds balance|out of gas/i.test(text)) return "gas";
  if (/No wallet found/i.test(text)) return "nowallet";
  if (errorName(e, text) && byName[errorName(e, text)!]) return "contract";
  return "other";
}

export function friendly(e: any): string {
  const text = String(e?.shortMessage ?? e?.message ?? e) + " " + String(e?.details ?? "");
  const r = reason(e);
  if (r === "rejected") return "You cancelled it in your wallet. Nothing was sent.";
  if (r === "pending") return "Your wallet already has a request open. Open your wallet and finish or close it.";
  if (r === "unauthorized") return "Your wallet has not connected this page yet. Press Connect wallet first.";
  if (r === "network") return "Your wallet is on a different network. Switch it to X Layer and try again.";
  if (r === "gas") return "This wallet does not have enough OKB to pay the network fee.";
  if (r === "nowallet") return "No wallet found. Open this page inside your wallet app's browser, or install a wallet extension.";
  const name = errorName(e, text);
  if (name && byName[name]) return byName[name];
  const t = String(e?.shortMessage ?? e?.message ?? e);
  return t.length > 160 ? t.slice(0, 160) + "…" : t;
}
