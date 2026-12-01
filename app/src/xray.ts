// Address X-ray: public facts about an address from X Layer, to spot an address-poisoning trap before a send.
// Poisoners make an address with the same ends as one you use, then send you tiny or zero token
// transfers from it so it shows up in your history. A fresh trap address has often never sent a transaction
// of its own (tokens are pushed from elsewhere), and it is not one you have paid before.
import { parseAbiItem, type Address, type PublicClient } from "viem";
import { LOG_RANGE } from "./logs";

export const DUST_BLOCKS = 2000n;
const transfer = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)");

export interface ChainFacts { contract: boolean; nonce: number; balance: bigint }
export interface Dust { token: Address; to: Address; value: bigint; block: bigint }

export async function chainFacts(client: PublicClient, a: Address): Promise<ChainFacts> {
  const [code, nonce, balance] = await Promise.all([client.getCode({ address: a }), client.getTransactionCount({ address: a }), client.getBalance({ address: a })]);
  return { contract: !!code && code !== "0x", nonce, balance };
}

/** Token transfers FROM `a` TO any of `watch` in the latest blocks, read in 100-block pieces, a few at a time. */
export async function recentTransfers(client: PublicClient, a: Address, watch: Address[], signal: AbortSignal, blocks = DUST_BLOCKS, parallel = 4): Promise<{ found: Dust[]; from: bigint; to: bigint }> {
  const head = await client.getBlockNumber();
  const from = head >= blocks ? head - blocks + 1n : 0n;
  const ranges: [bigint, bigint][] = [];
  for (let x = head; x >= from; x -= LOG_RANGE) { ranges.push([x - LOG_RANGE + 1n > from ? x - LOG_RANGE + 1n : from, x]); if (x < LOG_RANGE) break; }
  const found: Dust[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(parallel, ranges.length) }, async () => {
    while (next < ranges.length) {
      if (signal.aborted) throw new DOMException("stopped", "AbortError");
      const [lo, hi] = ranges[next++];
      const logs = await client.getLogs({ event: transfer, args: { from: a, to: watch }, fromBlock: lo, toBlock: hi });
      for (const l of logs) found.push({ token: l.address, to: l.args.to as Address, value: l.args.value as bigint, block: l.blockNumber as bigint });
    }
  }));
  return { found: found.sort((x, y) => Number(y.block - x.block)), from, to: head };
}

export type Tone = "safe" | "wait" | "danger" | "neutral";
export interface VaultFacts { saved: "active" | "ready-soon" | null; paidBefore: boolean; twin?: string; twinName?: string; isVaultKey?: "owner" | "guardian" | "vault" }

/** One line that sums it up, worst news first. */
export function verdict(c: ChainFacts | null, v: VaultFacts, dust: Dust[] | null): { tone: Tone; text: string } {
  const zero = dust?.some((d) => d.value === 0n);
  if (v.twin) return { tone: "danger", text: `Do not send. This copies the start and end of ${v.twinName ?? "an address you know"}, but the middle is different.` };
  if (zero) return { tone: "danger", text: "Careful. This address sent you empty token transfers recently. That is how scammers slip a fake address into your history." };
  if (v.isVaultKey === "vault") return { tone: "danger", text: "This is the vault itself. Sending to it does nothing useful." };
  if (v.saved === "active") return { tone: "safe", text: "An address you saved. It looks fine." };
  if (v.paidBefore) return { tone: "safe", text: "You have paid this address before. It looks fine." };
  if (dust && dust.length) return { tone: "wait", text: "This address sent tokens to you recently. If you do not know why, check it with the person another way." };
  if (v.saved === "ready-soon") return { tone: "wait", text: "An address you saved recently. Check it once more while it gets ready." };
  if (c && !c.contract && c.nonce === 0) return { tone: "wait", text: "A brand-new address: it has never sent anything. Fine for a new wallet, but make sure the person gave it to you directly." };
  if (c?.contract) return { tone: "neutral", text: "This is an app (a contract), not a personal wallet. Only go on if you meant to pay an app." };
  return { tone: "neutral", text: "An address in use that you have not paid before. Check it with the person another way." };
}
