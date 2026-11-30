// Reads a vault from the chain: settings, balances, waiting actions and a short activity list.
import { useCallback, useEffect, useRef, useState } from "react";
import { getAddress, type Address, type PublicClient } from "viem";
import { vaultAbi } from "./vault";
import { readInPieces } from "./logs";
import { NATIVE } from "./words";
import type { ActionRow, ActivityItem, TokenInfo, View } from "./types";

export const erc20 = [
  { type: "function", name: "symbol", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
  { type: "function", name: "decimals", stateMutability: "view", inputs: [], outputs: [{ type: "uint8" }] },
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "allowance", stateMutability: "view", inputs: [{ type: "address" }, { type: "address" }], outputs: [{ type: "uint256" }] },
] as const;

// Event history is kept in this browser so a returning visit only reads the blocks since last time.
const keep = (chain: number | undefined, vault: string, from: bigint) => `lk-logs:${chain}:${vault.toLowerCase()}:${from}`;
const dump = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === "bigint" ? { $big: x.toString() } : x));
const load_ = (s: string) => JSON.parse(s, (_, x) => (x && typeof x === "object" && "$big" in x ? BigInt(x.$big) : x));

const SHOWN = new Set(["Sent", "Queued", "Executed", "Cancelled", "Frozen", "Unfrozen", "RecipientAdded", "RecipientRemoved", "ApprovalSet", "ApprovalRevoked", "Deposited", "UnfreezeRequested", "DelaySet", "DailyCapSet", "GuardianSet", "OwnerSet"]);

export function useVault(client: PublicClient, vault: Address | "", fromBlock: bigint) {
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cache = useRef<{ vault?: string; from?: bigint; next: bigint; logs: any[]; times: Map<bigint, number> }>({ next: 0n, logs: [], times: new Map() });

  const load = useCallback(async () => {
    if (!vault) return;
    try {
      const read = (functionName: string, args: any[] = []) =>
        client.readContract({ address: vault, abi: vaultAbi, functionName: functionName as any, args: args as any }) as Promise<any>;
      const [owner, guardian, delay, frozen, ownerUnfreeze, guardianUnfreeze, block, pp, pc] = await Promise.all([
        read("owner"), read("guardian"), read("delay"), read("frozen"), read("ownerUnfreeze"), read("guardianUnfreeze"),
        client.getBlock(), read("policyProcessor"), read("policyCircuit"),
      ]);
      const c = cache.current;
      if (c.vault !== vault || c.from !== fromBlock) { c.vault = vault; c.from = fromBlock; c.next = fromBlock; c.logs = [];
        try { const saved = localStorage.getItem(keep(client.chain?.id, vault, fromBlock)); if (saved) { const o = load_(saved); c.next = o.next; c.logs = o.logs; } } catch { /* no storage, read it all */ }
      }
      const head = block.number;
      if (head >= c.next) {
        // the public RPC refuses log reads over 100 blocks, so read in pieces and only what is new
        const fresh = await readInPieces((a, b) => client.getContractEvents({ address: vault, abi: vaultAbi, fromBlock: a, toBlock: b }) as Promise<any[]>, c.next, head);
        c.logs = c.logs.concat(fresh);
        c.next = head + 1n;
        try { localStorage.setItem(keep(client.chain?.id, vault, fromBlock), dump({ next: c.next, logs: c.logs })); } catch { /* storage full or blocked */ }
      }
      const rec = new Map<string, number>(), counter = new Set<string>(), ids: bigint[] = [];
      const tokenSet = new Set<string>([NATIVE]);
      const appr = new Map<string, { token: string; spender: string; expiry: number; amount: bigint; left: bigint }>();
      for (const l of c.logs) {
        const a = l.args;
        switch (l.eventName) {
          case "RecipientAdded": rec.set(a.to.toLowerCase(), Number(a.activeAt)); break;
          case "RecipientRemoved": rec.delete(a.to.toLowerCase()); break;
          case "DailyCapSet": tokenSet.add(a.token); break;
          case "Sent": counter.add(a.to); tokenSet.add(a.token); break;
          case "Queued": ids.push(a.id); if (a.token) tokenSet.add(a.token); break; // a queued address is not trusted until money actually went there
          case "ApprovalSet": appr.set(a.token + a.spender, { token: a.token, spender: a.spender, expiry: Number(a.expiry), amount: a.amount, left: a.amount }); break;
          case "ApprovalRevoked": appr.delete(a.token + a.spender); break;
        }
      }
      const tokens: Record<string, TokenInfo> = {};
      await Promise.all([...tokenSet].map(async (t) => {
        const [cap, remaining] = await Promise.all([read("dailyCap", [t]), read("remainingToday", [t])]);
        if (t === NATIVE) {
          tokens[t] = { symbol: "OKB", decimals: 18, balance: await client.getBalance({ address: vault }), cap, remaining };
        } else {
          const [symbol, decimals, balance] = await Promise.all([
            client.readContract({ address: t as Address, abi: erc20, functionName: "symbol" }).catch(() => "TOKEN"),
            client.readContract({ address: t as Address, abi: erc20, functionName: "decimals" }).catch(() => 18),
            client.readContract({ address: t as Address, abi: erc20, functionName: "balanceOf", args: [vault] }).catch(() => 0n),
          ]);
          tokens[t] = { symbol: symbol as string, decimals: Number(decimals), balance: balance as bigint, cap, remaining };
        }
      }));
      const actions: ActionRow[] = await Promise.all(ids.map(async (id) => {
        const a = await read("getAction", [id]);
        return { id, kind: Number(a.kind), token: a.token, to: a.to, amount: a.amount, duration: a.duration, data: a.data, eta: Number(a.eta), done: a.done, cancelled: a.cancelled };
      }));

      // how much of each approval is still unspent: the token itself knows (the used part is what the app pulled)
      await Promise.all([...appr.values()].map(async (p) => {
        try { p.left = (await client.readContract({ address: p.token as Address, abi: erc20, functionName: "allowance", args: [vault, p.spender as Address] })) as bigint; } catch { /* keep the full amount */ }
      }));

      // the newest events, with their times (blocks are looked up once and remembered)
      const shown = c.logs.filter((l) => SHOWN.has(l.eventName)).slice(-60).reverse();
      const lastFreeze = [...c.logs].reverse().find((l) => l.eventName === "Frozen");
      const need = [...new Set([...shown.map((l) => l.blockNumber as bigint), ...(lastFreeze ? [lastFreeze.blockNumber as bigint] : [])])].filter((b) => !c.times.has(b)).slice(0, 30);
      await Promise.all(need.map(async (b) => { try { c.times.set(b, Number((await client.getBlock({ blockNumber: b })).timestamp)); } catch { /* shown without a time */ } }));
      const activity: ActivityItem[] = shown.map((l) => ({ key: `${l.transactionHash}-${l.logIndex}`, name: l.eventName, args: l.args, block: l.blockNumber, time: c.times.get(l.blockNumber) }));

      setView({
        owner, guardian, delay: Number(delay), frozen, ownerUnfreeze, guardianUnfreeze,
        recipients: [...rec].map(([address, activeAt]) => ({ address: getAddress(address), activeAt })),
        counterparties: [...counter], tokens, actions: actions.reverse(), approvals: [...appr.values()],
        policy: pp === NATIVE ? null : { processor: pp, circuit: String(pc) },
        activity, frozenBy: frozen && lastFreeze ? { by: lastFreeze.args.by, time: c.times.get(lastFreeze.blockNumber) } : undefined,
        now: Number(block.timestamp), readAt: Date.now(),
      });
      setError(null);
    } catch (e: any) {
      setError(e.shortMessage || e.message);
    }
  }, [client, vault, fromBlock]);

  useEffect(() => { setView(null); setError(null); }, [vault, client]);
  useEffect(() => { load(); const t = setInterval(load, 8000); return () => clearInterval(t); }, [load]);
  return { view, error, reload: load };
}

/** Chain time that keeps ticking between reads, so a countdown moves every second. */
export function useChainNow(view: View | null): number {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, []);
  return view ? view.now + Math.floor((Date.now() - view.readAt) / 1000) : Math.floor(Date.now() / 1000);
}
