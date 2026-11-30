// Turns wallet and contract errors into sentences a person can act on.
const byName: Record<string, string> = {
  NotOwner: "Only the owner key can do that.",
  NotKey: "Only the owner or the guardian can do that.",
  NotSelf: "That change has to go through the waiting line.",
  IsFrozen: "The vault is frozen, so nothing can move. Both keys must unfreeze it first.",
  UnlimitedApproval: "Unlimited approvals are refused. Pick a number.",
  BadParams: "Some of the details are not allowed. Check the addresses and numbers.",
  TooEarly: "It is not ready yet. The waiting time has not ended.",
  Expired: "This waited too long and has expired. Queue it again.",
  NotPending: "This is no longer waiting. It may already be done or cancelled.",
};

export function friendly(e: any): string {
  const text = String(e?.shortMessage ?? e?.message ?? e);
  let n: any = e;
  for (let i = 0; i < 6 && n; i++, n = n.cause) {
    const name = n?.data?.errorName ?? n?.errorName;
    if (name && byName[name]) return byName[name];
  }
  if (e?.code === 4001 || /user (rejected|denied)|rejected the request/i.test(text)) return "You cancelled it in your wallet. Nothing was sent.";
  if (/insufficient funds/i.test(text)) return "This wallet does not have enough OKB to pay the network fee.";
  if (/No wallet found/i.test(text)) return "No wallet found. Open this page inside your wallet app's browser, or install a wallet extension.";
  for (const [k, v] of Object.entries(byName)) if (text.includes(k)) return v;
  return text.length > 160 ? text.slice(0, 160) + "…" : text;
}
