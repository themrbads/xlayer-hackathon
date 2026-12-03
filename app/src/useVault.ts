// Reads a vault from the chain: settings, balances, waiting actions and a short activity list.
import { useCallback, useEffect, useRef, useState } from "react";
import { getAddress, type Address, type PublicClient } from "viem";
import { vaultAbi } from "./vault";
import { readInPieces } from "./logs";
import { NATIVE } from "./words";
import { setChainTime } from "./clock";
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

const SHOWN = new Set(["LookalikeHeld", "LookalikeSaved", "Released", "AgentModeSet", "Sent", "Queued", "Executed", "Cancelled", "Frozen", "Unfrozen", "RecipientAdded", "RecipientRemoved", "ApprovalSet", "ApprovalRevoked", "Deposited", "UnfreezeRequested", "DelaySet", "DailyCapSet", "GuardianSet", "OwnerSet"]);

// Version 1 vaults return an action without the "held" field, so they are read with their own shape.
const getActionV1 = [{ type: "function", name: "getAction", stateMutability: "view", inputs: [{ name: "id", type: "uint256" }], outputs: [{ type: "tuple", components: [
  { name: "kind", type: "uint8" }, { name: "done", type: "bool" }, { name: "cancelled", type: "bool" }, { name: "eta", type: "uint64" },
  { name: "duration", type: "uint64" }, { name: "token", type: "address" }, { name: "to", type: "address" }, { name: "amount", type: "uint256" }, { name: "data", type: "bytes" },
] }] }] as const;

const HISTORY_BLOCKS = 40; // how many blocks with events the first visit walks back through

type Cache = { next: bigint; logs: any[]; times: Map<bigint, number>; newest: bigint; v2?: boolean; loaded: boolean };

/** Two reads of the same vault are the same when everything but the read time matches. */
function same(a: any, b: any): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (!same(a[k], b[k])) return false;
  return true;
}
export const sameView = (a: View, b: View) => same({ ...a, now: 0, readAt: 0 }, { ...b, now: 0, readAt: 0 });

export function useVault(client: PublicClient, vault: Address | "", fromBlock: bigint) {
  // the view belongs to one vault: a new vault starts empty (skeletons once), a refresh keeps the old view on screen
  const key = `${client.chain?.id}:${vault.toLowerCase()}:${fromBlock}`;
  const [state, setState] = useState<{ key: string; view: View | null; error: string | null }>({ key, view: null, error: null });
  const keyNow = useRef(key);
  keyNow.current = key;
  const caches = useRef(new Map<string, Cache>());
  const running = useRef<{ key: string; p: Promise<void> } | null>(null);
  const queued = useRef<Promise<void> | null>(null);

  const readOnce = useCallback(async (k: string) => {
    if (!vault) return;
    const mine = () => keyNow.current === k; // an answer for a vault that is no longer open is dropped
    let c = caches.current.get(k);
    if (!c) {
      c = { next: fromBlock, logs: [], times: new Map(), newest: 0n, loaded: false };
      try { const saved = localStorage.getItem(keep(client.chain?.id, vault, fromBlock)); if (saved) { const o = load_(saved); c.next = o.next ?? fromBlock; c.logs = o.logs; c.newest = o.newest ?? 0n; } } catch { /* no storage, read it again */ }
      caches.current.set(k, c);
    }
    try {
      const read = (functionName: string, args: any[] = []) =>
        (client.readContract as any)({ address: vault, abi: vaultAbi, functionName, args }) as Promise<any>;
      // Version 2 reads go out in the same round trip as the rest; on a version 1 vault they fail, which is how we tell.
      const tryV2 = c.v2 !== false;
      const r2 = (fn: string, args: any[] = []) => (tryV2 ? read(fn, args).catch(() => undefined) : Promise.resolve(undefined));
      const [owner, guardian, delay, frozen, ownerUnfreeze, guardianUnfreeze, block, pp, pc, agent, lastEvent, saved, payees, tokenList, apprList, acts] = await Promise.all([
        read("owner"), read("guardian"), read("delay"), read("frozen"), read("ownerUnfreeze"), read("guardianUnfreeze"),
        client.getBlock(), read("policyProcessor"), read("policyCircuit"),
        r2("ownerIsAgent"), r2("lastEventBlock"), r2("savedList"), r2("payeeList"), r2("tokenList"), r2("approvalList"), r2("getActions", [0n, 30n]),
      ]);
      if (c.v2 === undefined) c.v2 = lastEvent !== undefined;
      const v2 = c.v2;
      const head = block.number as bigint;
      if (mine()) setChainTime(Number(block.timestamp), Date.now(), !c.loaded);

      // limits and balances for the tokens the vault lists itself (version 2) start now, alongside the history read
      const readToken = async (t: string): Promise<TokenInfo> => {
        if (t === NATIVE) {
          const [cap, remaining, balance] = await Promise.all([read("dailyCap", [t]), read("remainingToday", [t]), client.getBalance({ address: vault })]);
          return { symbol: "OKB", decimals: 18, balance, cap, remaining };
        }
        const [cap, remaining, symbol, decimals, balance] = await Promise.all([
          read("dailyCap", [t]), read("remainingToday", [t]),
          client.readContract({ address: t as Address, abi: erc20, functionName: "symbol" }).catch(() => "TOKEN"),
          client.readContract({ address: t as Address, abi: erc20, functionName: "decimals" }).catch(() => 18),
          client.readContract({ address: t as Address, abi: erc20, functionName: "balanceOf", args: [vault] }).catch(() => 0n),
        ]);
        return { symbol: symbol as string, decimals: Number(decimals), balance: balance as bigint, cap, remaining };
      };
      const earlyList = [...new Set([NATIVE, ...((v2 ? tokenList : []) as string[])])];
      const early = Promise.all(earlyList.map(async (t) => [t, await readToken(t)] as const));

      // history: version 2 walks the trail back from the newest block with events; version 1 replays every block
      if (v2) {
        const fresh: any[] = [];
        let b = lastEvent as bigint, steps = 0;
        const limit = c.newest === 0n ? HISTORY_BLOCKS : 200;
        while (b > c.newest && b !== 0n && steps < limit) {
          const logs = (await client.getContractEvents({ address: vault, abi: vaultAbi, fromBlock: b, toBlock: b })) as any[];
          fresh.unshift(...logs);
          const t = logs.find((l) => l.eventName === "Trail");
          b = t ? (t.args.previousBlock as bigint) : 0n;
          steps++;
        }
        if (fresh.length) {
          c.logs = c.logs.concat(fresh).slice(-400);
          c.newest = lastEvent as bigint;
          try { localStorage.setItem(keep(client.chain?.id, vault, fromBlock), dump({ newest: c.newest, logs: c.logs })); } catch { /* storage full or blocked */ }
        }
      } else if (head >= c.next) {
        // the public RPC refuses log reads over 100 blocks, so read in pieces and only what is new
        const fresh = await readInPieces((a, b) => client.getContractEvents({ address: vault, abi: vaultAbi, fromBlock: a, toBlock: b }) as Promise<any[]>, c.next, head);
        c.logs = c.logs.concat(fresh);
        c.next = head + 1n;
        try { localStorage.setItem(keep(client.chain?.id, vault, fromBlock), dump({ next: c.next, logs: c.logs })); } catch { /* storage full or blocked */ }
      }

      const rec = new Map<string, number>(), counter = new Set<string>(), ids: bigint[] = [];
      const tokenSet = new Set<string>([NATIVE]);
      const appr = new Map<string, { token: string; spender: string; expiry: number; amount: bigint; left: bigint }>();
      const twins = new Map<string, string>();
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
          case "LookalikeSaved": twins.set(a.to.toLowerCase(), a.twin); break;
        }
      }
      let recipients: { address: string; activeAt: number }[];
      let actions: ActionRow[];
      let approvals: { token: string; spender: string; expiry: number; amount: bigint; left: bigint }[];
      if (v2) {
        // the vault itself is the source of truth; history only adds the original approval amounts
        recipients = (saved[0] as string[]).map((address, i) => ({ address: getAddress(address), activeAt: Number(saved[1][i]) }));
        for (const t of tokenList as string[]) tokenSet.add(t);
        approvals = (apprList[0] as string[]).map((token, i) => {
          const spender = apprList[1][i] as string;
          const known = appr.get(token + spender);
          return { token, spender, expiry: Number(apprList[2][i]), amount: known?.amount ?? 0n, left: known?.amount ?? 0n };
        });
        actions = (acts[0] as bigint[]).map((id, i) => {
          const a = acts[1][i];
          return { id, kind: Number(a.kind), token: a.token, to: a.to, amount: a.amount, duration: a.duration, data: a.data, eta: Number(a.eta), done: a.done, cancelled: a.cancelled, held: a.held };
        });
        for (const p of payees as string[]) counter.add(p);
      } else {
        recipients = [...rec].map(([address, activeAt]) => ({ address: getAddress(address), activeAt }));
        approvals = [...appr.values()];
        actions = (await Promise.all(ids.map(async (id) => {
          const a: any = await (client.readContract as any)({ address: vault, abi: getActionV1, functionName: "getAction", args: [id] });
          return { id, kind: Number(a.kind), token: a.token, to: a.to, amount: a.amount, duration: a.duration, data: a.data, eta: Number(a.eta), done: a.done, cancelled: a.cancelled, held: false };
        }))).reverse();
      }

      const tokens: Record<string, TokenInfo> = {};
      for (const [t, info] of await early) tokens[t] = info;
      const allowances = Promise.all(approvals.map(async (p) => {
        try { p.left = (await client.readContract({ address: p.token as Address, abi: erc20, functionName: "allowance", args: [vault, p.spender as Address] })) as bigint; if (p.amount === 0n) p.amount = p.left; } catch { /* keep the full amount */ }
      }));
      await Promise.all([...tokenSet].filter((t) => !tokens[t]).map(async (t) => { tokens[t] = await readToken(t); }));

      // how much of each approval is still unspent: the token itself knows (the used part is what the app pulled)
      await allowances;

      // the newest events, with their times (blocks are looked up once and remembered)
      const shown = c.logs.filter((l) => SHOWN.has(l.eventName)).slice(-60).reverse();
      const lastFreeze = [...c.logs].reverse().find((l) => l.eventName === "Frozen");
      const need = [...new Set([...shown.map((l) => l.blockNumber as bigint), ...(lastFreeze ? [lastFreeze.blockNumber as bigint] : [])])].filter((b) => !c.times.has(b)).slice(0, 30);
      const make = (): View => ({
        owner, guardian, delay: Number(delay), frozen, ownerUnfreeze, guardianUnfreeze,
        recipients, counterparties: [...counter], tokens, actions, approvals,
        policy: pp === NATIVE ? null : { processor: pp, circuit: String(pc) },
        activity: shown.map((l): ActivityItem => ({ key: `${l.transactionHash}-${l.logIndex}`, name: l.eventName, args: l.args, block: l.blockNumber, time: c.times.get(l.blockNumber) })),
        frozenBy: frozen && lastFreeze ? { by: lastFreeze.args.by, time: c.times.get(lastFreeze.blockNumber) } : undefined,
        agent: Boolean(agent), version: v2 ? 2 : 1, twins: Object.fromEntries(twins),
        now: Number(block.timestamp), readAt: Date.now(),
      });
      const commit = (v: View) => mine() && setState((s) => ({ key: k, view: s.key === k && s.view && sameView(s.view, v) ? s.view : v, error: null }));
      // the first visit draws at once and fills the event times in a moment later; a refresh keeps the
      // old view on screen and swaps in the new one once, complete, so nothing on screen moves twice
      const first = !c.loaded;
      if (first || !need.length) commit(make());
      if (need.length) {
        await Promise.all(need.map(async (b) => { try { c!.times.set(b, Number((await client.getBlock({ blockNumber: b })).timestamp)); } catch { /* shown without a time */ } }));
        commit(make());
      }
      c.loaded = true;
    } catch (e: any) {
      if (mine()) setState((s) => (s.key === k ? { ...s, error: e.shortMessage || e.message } : { key: k, view: null, error: e.shortMessage || e.message }));
    }
  }, [client, vault, fromBlock]);

  /** Reads the vault. If a read is already running, one more runs right after it, so a caller always gets fresh data. */
  const reload = useCallback((): Promise<void> => {
    if (!vault) return Promise.resolve();
    const k = key;
    const cur = running.current;
    if (cur && cur.key === k) {
      if (!queued.current) queued.current = cur.p.then(() => { queued.current = null; return reload(); });
      return queued.current;
    }
    const p: Promise<void> = readOnce(k).finally(() => { if (running.current?.p === p) running.current = null; });
    running.current = { key: k, p };
    return p;
  }, [key, vault, readOnce]);
  // the timer and coming back to the tab only read when nothing is running yet
  const poll = useCallback(() => { if (!running.current || running.current.key !== key) void reload(); }, [key, reload]);

  useEffect(() => {
    poll();
    const t = setInterval(poll, 8000);
    // back from the wallet app, another tab or the back/forward cache: read now instead of waiting for the timer
    // (a phone may have paused the timer, and the read also sets the chain clock again)
    const back = () => { if (document.visibilityState === "visible") poll(); };
    window.addEventListener("focus", back);
    window.addEventListener("pageshow", back);
    document.addEventListener("visibilitychange", back);
    return () => { clearInterval(t); window.removeEventListener("focus", back); window.removeEventListener("pageshow", back); document.removeEventListener("visibilitychange", back); };
  }, [poll]);

  const mineNow = state.key === key;
  return { view: mineNow ? state.view : null, error: mineNow ? state.error : null, reload };
}
