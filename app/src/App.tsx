import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getAddress, isAddress as viemIsAddress, parseEther, parseUnits, type Address } from "viem";
import { vaultAbi, vaultBytecode } from "./vault";
import { chains, ensureChain, publicFor, walletFor, type ChainId } from "./chain";
import { checkAddress, chunks, diffMask, isAddress } from "./lookalike";
import { readInPieces } from "./logs";
import { NATIVE, amountText, describeAction, short, wait, when, type TokenMeta } from "./words";

const erc20 = [
  { type: "function", name: "symbol", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
  { type: "function", name: "decimals", stateMutability: "view", inputs: [], outputs: [{ type: "uint8" }] },
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }] },
] as const;

interface ActionRow {
  id: bigint; kind: number; token: string; to: string; amount: bigint; duration: bigint; data: string;
  eta: number; done: boolean; cancelled: boolean;
}
interface TokenInfo extends TokenMeta { balance: bigint; cap: bigint; remaining: bigint }
interface View {
  owner: Address; guardian: Address; delay: number; frozen: boolean; ownerUnfreeze: boolean; guardianUnfreeze: boolean;
  recipients: { address: string; activeAt: number }[];
  counterparties: string[];
  tokens: Record<string, TokenInfo>;
  actions: ActionRow[];
  approvals: { token: string; spender: string; expiry: number }[];
  policy: { processor: string; circuit: string } | null;
  now: number;
}

const params = new URLSearchParams(location.search);
const GRACE = 7 * 24 * 3600;

export default function App() {
  const [chainId, setChainId] = useState<ChainId>((Number(params.get("n")) === 196 ? 196 : Number(params.get("n")) === 31337 ? 31337 : 1952) as ChainId);
  const [vault, setVault] = useState<Address | "">((params.get("v") as Address) || "");
  const logCache = useRef<{ vault?: string; from?: bigint; next: bigint; logs: any[] }>({ next: 0n, logs: [] });
  const [fromBlock, setFromBlock] = useState<bigint>(BigInt(params.get("b") || 0));
  const [account, setAccount] = useState<Address | "">("");
  const [view, setView] = useState<View | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "bad" | "warn"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const client = useMemo(() => publicFor(chainId), [chainId]);

  // ---------------------------------------------------------------- wallet
  const connect = useCallback(async () => {
    try {
      await ensureChain(chainId);
      const [a] = await walletFor(chainId).requestAddresses();
      setAccount(getAddress(a));
    } catch (e: any) {
      setMsg({ kind: "bad", text: e.shortMessage || e.message });
    }
  }, [chainId]);

  useEffect(() => {
    const eth = (window as any).ethereum;
    if (!eth) return;
    const onAcc = (a: string[]) => setAccount(a[0] ? getAddress(a[0]) : "");
    eth.request({ method: "eth_accounts" }).then(onAcc).catch(() => {});
    eth.on?.("accountsChanged", onAcc);
    return () => eth.removeListener?.("accountsChanged", onAcc);
  }, []);

  // ------------------------------------------------------------ read vault
  const load = useCallback(async () => {
    if (!vault) return;
    try {
      const read = (functionName: string, args: any[] = []) =>
        client.readContract({ address: vault, abi: vaultAbi, functionName: functionName as any, args: args as any }) as Promise<any>;
      const [owner, guardian, delay, frozen, ownerUnfreeze, guardianUnfreeze, block, pp, pc] = await Promise.all([
        read("owner"), read("guardian"), read("delay"), read("frozen"), read("ownerUnfreeze"), read("guardianUnfreeze"),
        client.getBlock(), read("policyProcessor"), read("policyCircuit"),
      ]);
      const cache = logCache.current;
      if (cache.vault !== vault || cache.from !== fromBlock) { cache.vault = vault; cache.from = fromBlock; cache.next = fromBlock; cache.logs = []; }
      const head = block.number;
      if (head >= cache.next) {
        const fresh = await readInPieces((a, b) => client.getContractEvents({ address: vault, abi: vaultAbi, fromBlock: a, toBlock: b }) as Promise<any[]>, cache.next, head);
        cache.logs = cache.logs.concat(fresh);
        cache.next = head + 1n;
      }
      const logs = cache.logs;
      const rec = new Map<string, number>();
      const tokenSet = new Set<string>([NATIVE]);
      const counter = new Set<string>();
      const ids: bigint[] = [];
      const appr = new Map<string, { token: string; spender: string; expiry: number }>();
      for (const l of logs as any[]) {
        const a = l.args;
        switch (l.eventName) {
          case "RecipientAdded": rec.set(a.to.toLowerCase(), Number(a.activeAt)); break;
          case "RecipientRemoved": rec.delete(a.to.toLowerCase()); break;
          case "DailyCapSet": tokenSet.add(a.token); break;
          case "Sent": counter.add(a.to); tokenSet.add(a.token); break;
          case "Queued": ids.push(a.id); if (a.token) tokenSet.add(a.token); break; // a queued address is not trusted until money actually went there
          case "ApprovalSet": appr.set(a.token + a.spender, { token: a.token, spender: a.spender, expiry: Number(a.expiry) }); break;
          case "ApprovalRevoked": appr.delete(a.token + a.spender); break;
        }
      }
      const tokens: Record<string, TokenInfo> = {};
      await Promise.all([...tokenSet].map(async (t) => {
        const [cap, remaining] = await Promise.all([read("dailyCap", [t]), read("remainingToday", [t])]);
        if (t === NATIVE) {
          const balance = await client.getBalance({ address: vault });
          tokens[t] = { symbol: "OKB", decimals: 18, balance, cap, remaining };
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
        return { id, kind: Number(a.kind), token: a.token, to: a.to, amount: a.amount, duration: a.duration, data: a.data,
          eta: Number(a.eta), done: a.done, cancelled: a.cancelled };
      }));
      setView({
        owner, guardian, delay: Number(delay), frozen, ownerUnfreeze, guardianUnfreeze,
        recipients: [...rec].map(([address, activeAt]) => ({ address: getAddress(address), activeAt })),
        counterparties: [...counter], tokens, actions: actions.reverse(), approvals: [...appr.values()],
        policy: pp === NATIVE ? null : { processor: pp, circuit: String(pc) },
        now: Number(block.timestamp),
      });
    } catch (e: any) {
      setMsg({ kind: "bad", text: "Could not read the vault: " + (e.shortMessage || e.message) });
    }
  }, [client, vault, fromBlock]);

  useEffect(() => { load(); const t = setInterval(load, 8000); return () => clearInterval(t); }, [load]);

  const role = !view || !account ? "visitor"
    : account.toLowerCase() === view.owner.toLowerCase() ? "owner"
    : account.toLowerCase() === view.guardian.toLowerCase() ? "guardian" : "visitor";

  const meta = (t: string): TokenMeta | undefined => view?.tokens[t] ?? (t === NATIVE ? { symbol: "OKB", decimals: 18 } : undefined);

  // ----------------------------------------------------------- write helper
  async function run(label: string, fn: () => Promise<`0x${string}`>) {
    setBusy(true); setMsg(null);
    try {
      await ensureChain(chainId);
      const hash = await fn();
      await client.waitForTransactionReceipt({ hash });
      setMsg({ kind: "ok", text: label + " done." });
      await load();
    } catch (e: any) {
      setMsg({ kind: "bad", text: label + " failed: " + (e.shortMessage || e.message) });
    } finally { setBusy(false); }
  }
  const write = (functionName: string, args: any[], value?: bigint) => () =>
    walletFor(chainId).writeContract({
      address: vault as Address, abi: vaultAbi, functionName: functionName as any, args: args as any,
      account: account as Address, chain: chains[chainId], value,
    } as any);

  // ------------------------------------------------------------- the page
  return (
    <main>
      <h1>LATCHKEY</h1>
      <p className="sub">A vault with two keys. Money leaves fast only to saved addresses, and everything else waits where either key can stop it.</p>
      <div className="bar">
        <select value={chainId} onChange={(e) => { setChainId(Number(e.target.value) as ChainId); setView(null); }}>
          <option value={1952}>X Layer testnet</option>
          <option value={196}>X Layer mainnet</option>
        </select>
        {account
          ? <span>Connected: <span className="mono">{short(account)}</span> <span className="hl b">{role}</span></span>
          : <button onClick={connect}>Connect wallet</button>}
        {vault && <button onClick={() => {
          const link = `${location.origin}${location.pathname}?v=${vault}&b=${fromBlock}&n=${chainId}`;
          navigator.clipboard?.writeText(link); setMsg({ kind: "ok", text: "Link copied. Open it in the guardian's phone wallet browser: " + link });
        }}>Copy link for the guardian</button>}
      </div>
      {chainId === 196 && <p className="note warn">Mainnet. This contract is unaudited. Use small amounts only.</p>}
      {msg && <p className={"note " + msg.kind}>{msg.text}</p>}

      {!vault && <Create chainId={chainId} account={account} connect={connect} setMsg={setMsg} onCreated={(a: Address, b: bigint) => {
        setVault(a); setFromBlock(b);
        history.replaceState(null, "", `?v=${a}&b=${b}&n=${chainId}`);
      }} client={client} />}

      {vault && !view && <p>Reading the vault…</p>}
      {vault && view && <Dashboard {...{ vault: vault as Address, view, role, account, meta, busy, write, run, client, chainId }} />}
    </main>
  );
}

// ================================================================ create
function Create({ chainId, account, connect, setMsg, onCreated, client }: any) {
  const [guardian, setGuardian] = useState("");
  const [minutes, setMinutes] = useState("1440");
  const [cap, setCap] = useState("1");
  const [first, setFirst] = useState("");
  const [proc, setProc] = useState("");
  const [circuit, setCircuit] = useState("1");
  const [busy, setBusy] = useState(false);

  async function create() {
    try {
      setBusy(true); setMsg(null);
      if (!account) { await connect(); return; }
      if (!viemIsAddress(guardian)) throw new Error("The guardian must be a full wallet address.");
      if (getAddress(guardian) === account) throw new Error("The guardian must be a different wallet from yours.");
      const recips = first.split(/[\s,]+/).filter(Boolean);
      if (recips.some((r) => !viemIsAddress(r))) throw new Error("One of the saved addresses is not a full address.");
      if (proc && !viemIsAddress(proc)) throw new Error("The TapeOut processor must be a full address, or empty.");
      await ensureChain(chainId);
      const hash = await walletFor(chainId).deployContract({
        abi: vaultAbi, bytecode: vaultBytecode, account, chain: chains[chainId as ChainId],
        args: [account, getAddress(guardian), BigInt(Number(minutes) * 60), BigInt(7 * 24 * 3600), [NATIVE], [parseEther(cap)], recips.map(getAddress), proc ? getAddress(proc) : NATIVE, BigInt(proc ? circuit : 0)],
      });
      const r = await client.waitForTransactionReceipt({ hash });
      onCreated(r.contractAddress, r.blockNumber);
    } catch (e: any) {
      setMsg({ kind: "bad", text: "Could not create the vault: " + (e.shortMessage || e.message) });
    } finally { setBusy(false); }
  }

  return (
    <>
      <h2>Create a vault</h2>
      <p>You become the owner. The guardian is a second wallet, for example on your phone. It can cancel and freeze but cannot send.</p>
      <label>Guardian wallet address</label>
      <input className="wide mono" value={guardian} onChange={(e) => setGuardian(e.target.value)} placeholder="0x…" />
      <div className="grid">
        <div><label>Wait before unusual sends (minutes)</label><input value={minutes} onChange={(e) => setMinutes(e.target.value)} /><p className="sub">1440 is 24 hours. Use 2 for a demo.</p></div>
        <div><label>Daily cap for OKB</label><input value={cap} onChange={(e) => setCap(e.target.value)} /><p className="sub">Most that can go to a saved address per day without waiting.</p></div>
      </div>
      <label>Saved addresses to start with (optional, separated by spaces)</label>
      <input className="wide mono" value={first} onChange={(e) => setFirst(e.target.value)} placeholder="0x… 0x…" />
      <details>
        <summary>Optional: a TapeOut circuit as an extra rule</summary>
        <p>A circuit on X Layer can add a limit to the fast lane. It gets two facts: is this more than half of what the vault holds, and has nothing been paid to this address before. With a NAND circuit, a big first payment waits even to a saved address. A circuit can only make the vault stricter. Leave empty to skip. Circuits exist on mainnet only.</p>
        <div className="grid">
          <div><label>TapeOut processor address</label><input className="wide mono" value={proc} onChange={(e) => setProc(e.target.value.trim())} placeholder="0x…" /></div>
          <div><label>Circuit id</label><input value={circuit} onChange={(e) => setCircuit(e.target.value)} /></div>
        </div>
      </details>
      <div className="bar"><button className="go" disabled={busy} onClick={create}>{account ? "Create vault" : "Connect wallet first"}</button></div>
      <p className="sub">Or open a vault you were sent a link for. Paste its link into this address bar.</p>
    </>
  );
}

// ============================================================== dashboard
function Dashboard({ vault, view, role, meta, busy, write, run, client, chainId }: any) {
  const isKey = role === "owner" || role === "guardian";
  const known: string[] = useMemo(
    () => [...new Set([...view.recipients.map((r: any) => r.address), ...view.counterparties])] as string[],
    [view]);
  const explorer = chains[chainId as ChainId].blockExplorers.default.url;

  return (
    <>
      <h2>Your vault</h2>
      <p className="mono">{vault} <a href={`${explorer}/address/${vault}`} target="_blank" rel="noreferrer">explorer</a></p>
      <table><tbody>
        <tr><th>Owner</th><td className="mono">{view.owner}</td></tr>
        <tr><th>Guardian</th><td className="mono">{view.guardian}</td></tr>
        <tr><th>Wait for unusual sends</th><td>{wait(view.delay)}</td></tr>
        <tr><th>TapeOut circuit rule</th><td className="mono">{view.policy ? `${view.policy.processor} circuit ${view.policy.circuit}` : "none"}</td></tr>
        <tr><th>Status</th><td>{view.frozen ? <span className="hl r">Frozen. Nothing can move.</span> : <span className="hl g">Active</span>}</td></tr>
      </tbody></table>

      <table>
        <thead><tr><th>Asset</th><th>In the vault</th><th>Daily cap</th><th>Left today</th></tr></thead>
        <tbody>{Object.entries(view.tokens).map(([t, i]: any) => (
          <tr key={t}><td>{i.symbol}{t !== NATIVE && <div className="mono">{short(t)}</div>}</td>
            <td>{amountText(i.balance, i)}</td><td>{i.cap === 0n ? "none (everything waits)" : amountText(i.cap, i)}</td><td>{amountText(i.remaining, i)}</td></tr>
        ))}</tbody>
      </table>
      <Deposit vault={vault} run={run} busy={busy} chainId={chainId} account={role} />

      <Freeze view={view} role={role} run={run} write={write} busy={busy} />
      <Send {...{ vault, view, role, meta, known, run, write, busy, client }} />
      <Approve {...{ vault, view, role, meta, known, run, write, busy, client }} />
      <Queue {...{ view, role, meta, run, write, busy }} />
      <Recipients {...{ view, role, known, run, write, busy, isKey }} />
      <Approvals {...{ view, meta, run, write, busy, isKey }} />
    </>
  );
}

function Deposit({ vault, run, busy, chainId, account }: any) {
  const [amt, setAmt] = useState("");
  return (
    <details>
      <summary>Add funds</summary>
      <p>Send tokens to the vault address above from any wallet. To add OKB from here:</p>
      <div className="bar">
        <input value={amt} onChange={(e) => setAmt(e.target.value)} placeholder="amount" />
        <button disabled={busy || !amt} onClick={() => run("Deposit", async () => {
          const eth = (window as any).ethereum; const [from] = await eth.request({ method: "eth_accounts" });
          return walletFor(chainId).sendTransaction({ account: from, chain: chains[chainId as ChainId], to: vault, value: parseEther(amt) });
        })}>Deposit</button>
      </div>
    </details>
  );
}

function Freeze({ view, role, run, write, busy }: any) {
  const isKey = role === "owner" || role === "guardian";
  if (!isKey) return null;
  return (
    <>
      <h2>Freeze</h2>
      {!view.frozen
        ? <><p>If something looks wrong, freeze. Either key can do it, and nothing can be sent, approved or run until both keys unfreeze.</p>
            <button className="stop" disabled={busy} onClick={() => run("Freeze", write("freeze", []))}>Freeze the vault</button></>
        : <><p>Frozen. Unfreezing needs both keys. Owner has {view.ownerUnfreeze ? "agreed" : "not agreed"}, guardian has {view.guardianUnfreeze ? "agreed" : "not agreed"}.</p>
            <button disabled={busy} onClick={() => run("Unfreeze request", write("requestUnfreeze", []))}>Agree to unfreeze</button></>}
    </>
  );
}

// ------------------------------------------------------------ address panel
function AddressCheck({ target, known, view }: { target: string; known: string[]; view: View }) {
  const r = checkAddress(target, known);
  if (!target) return null;
  if (r.verdict === "invalid") return <p className="note warn">That is not a full address (0x and 40 characters).</p>;
  const rec = view.recipients.find((x) => x.address.toLowerCase() === target.toLowerCase());
  if (r.verdict === "saved") {
    if (rec && rec.activeAt > view.now) return <p className="note warn">Saved, but still waiting until {when(rec.activeAt)}.</p>;
    return <p className="note ok">This address is saved or was used before.</p>;
  }
  if (r.verdict === "lookalike" && r.closest) {
    const m = diffMask(target, r.closest.address);
    const line = (a: string) => { let i = 0; return chunks(a).map((c, k) => { const s = i; i += 4; return <span key={k}>{[...c].map((ch, j) => m[s + j] ? ch : <mark key={j}>{ch}</mark>)} </span>; }); };
    return (
      <div className="note bad">
        <b>Warning: this address looks like one you know but it is a different address.</b> It matches the first {r.closest.start} and last {r.closest.end} characters.
        This is how address poisoning works. Compare the whole address.
        <div className="chunks">You typed: {line(target)}</div>
        <div className="chunks">You know:&nbsp; {line(r.closest.address)}</div>
      </div>
    );
  }
  return <p className="note warn">Not saved and never used. A send to it will wait {wait(view.delay)} and either key can cancel.</p>;
}

// -------------------------------------------------------------------- send
function TokenPick({ view, value, setValue, custom, setCustom }: any) {
  return (
    <>
      <select value={value} onChange={(e) => setValue(e.target.value)}>
        {Object.entries(view.tokens).map(([t, i]: any) => <option key={t} value={t}>{i.symbol}{t !== NATIVE ? " " + short(t) : ""}</option>)}
        <option value="custom">Another token…</option>
      </select>
      {value === "custom" && <input className="wide mono" placeholder="token address 0x…" value={custom} onChange={(e) => setCustom(e.target.value)} />}
    </>
  );
}

function useToken(view: View, client: any, pick: string, custom: string) {
  const token = pick === "custom" ? custom : pick;
  const [extra, setExtra] = useState<TokenMeta | undefined>();
  useEffect(() => {
    setExtra(undefined);
    if (pick !== "custom" || !viemIsAddress(custom)) return;
    Promise.all([
      client.readContract({ address: custom, abi: erc20, functionName: "symbol" }),
      client.readContract({ address: custom, abi: erc20, functionName: "decimals" }),
    ]).then(([s, d]: any) => setExtra({ symbol: s, decimals: Number(d) })).catch(() => setExtra(undefined));
  }, [pick, custom, client]);
  const m: TokenMeta | undefined = view.tokens[token] ?? extra;
  return { token, m };
}

function Send({ vault, view, role, known, run, write, busy, client }: any) {
  const [pick, setPick] = useState(NATIVE);
  const [custom, setCustom] = useState("");
  const [to, setTo] = useState("");
  const [amt, setAmt] = useState("");
  const { token, m } = useToken(view, client, pick, custom);
  const [preview, setPreview] = useState("");

  const amount = useMemo(() => { try { return amt && m ? parseUnits(amt, m.decimals) : 0n; } catch { return 0n; } }, [amt, m]);
  useEffect(() => {
    setPreview("");
    if (!isAddress(to) || amount === 0n || !viemIsAddress(token)) return;
    client.simulateContract({ address: vault, abi: vaultAbi, functionName: "send", args: [token, to, amount], account: view.owner })
      .then((r: any) => setPreview(r.result[0]
        ? "This will go out now, in one transaction."
        : `This will wait ${wait(view.delay)}. Either key can cancel it before then.`))
      .catch((e: any) => setPreview("This cannot be sent: " + (e.shortMessage || e.message)));
  }, [to, amount, token, vault, client, view.owner, view.delay]);

  return (
    <>
      <h2>Send</h2>
      <TokenPick {...{ view, value: pick, setValue: setPick, custom, setCustom }} />
      <label>To</label>
      <input className="wide mono" value={to} onChange={(e) => setTo(e.target.value.trim())} placeholder="0x…" />
      <AddressCheck target={to} known={known} view={view} />
      <label>Amount</label>
      <input value={amt} onChange={(e) => setAmt(e.target.value)} placeholder="0.0" />
      {preview && <p className="note">{preview}</p>}
      <div className="bar">
        <button className="go" disabled={busy || role !== "owner" || amount === 0n || !isAddress(to)}
          onClick={() => run("Send", write("send", [token, to, amount]))}>Send</button>
        {role !== "owner" && <span className="sub">Only the owner key can send.</span>}
      </div>
    </>
  );
}

// ---------------------------------------------------------------- approve
function Approve({ vault, view, role, known, run, write, busy, client }: any) {
  const [pick, setPick] = useState(Object.keys(view.tokens).find((t) => t !== NATIVE) ?? "custom");
  const [custom, setCustom] = useState("");
  const [spender, setSpender] = useState("");
  const [amt, setAmt] = useState("");
  const [hours, setHours] = useState("24");
  const { token, m } = useToken(view, client, pick, custom);
  const unlimited = /^(max|unlimited|∞)$/i.test(amt.trim());
  const amount = useMemo(() => { try { return amt && m && !unlimited ? parseUnits(amt, m.decimals) : 0n; } catch { return 0n; } }, [amt, m, unlimited]);
  const secs = BigInt(Math.max(0, Math.round(Number(hours) * 3600)));
  const [preview, setPreview] = useState("");

  useEffect(() => {
    setPreview("");
    if (!isAddress(spender) || amount === 0n || secs === 0n || !viemIsAddress(token)) return;
    client.simulateContract({ address: vault, abi: vaultAbi, functionName: "approveSpender", args: [token, spender, amount, secs], account: view.owner })
      .then((r: any) => setPreview(`${r.result[0] ? "Set right away." : "Will wait " + wait(view.delay) + "."} ${short(spender)} can then spend up to ${amountText(amount, m)} until ${when(view.now + Number(secs))}. There is no unlimited option.`))
      .catch((e: any) => setPreview("This cannot be set: " + (e.shortMessage || e.message)));
  }, [spender, amount, secs, token, vault, client, view.owner, view.delay, view.now, m]);

  return (
    <>
      <h2>Let an app spend</h2>
      <p>Apps that ask for an unlimited approval are how many drains start. Here every approval has a limit and an end date.</p>
      <TokenPick {...{ view, value: pick, setValue: setPick, custom, setCustom }} />
      <label>App or contract address (spender)</label>
      <input className="wide mono" value={spender} onChange={(e) => setSpender(e.target.value.trim())} placeholder="0x…" />
      <AddressCheck target={spender} known={known} view={view} />
      <div className="grid">
        <div><label>Most it can spend</label><input value={amt} onChange={(e) => setAmt(e.target.value)} placeholder="0.0" /></div>
        <div><label>Lasts (hours)</label><input value={hours} onChange={(e) => setHours(e.target.value)} /></div>
      </div>
      {unlimited && <p className="note bad">Unlimited approvals are refused. Pick a number.</p>}
      {preview && <p className="note">{preview}</p>}
      <button className="go" disabled={busy || role !== "owner" || amount === 0n || !isAddress(spender)}
        onClick={() => run("Approval", write("approveSpender", [token, spender, amount, secs]))}>Approve with a limit</button>
    </>
  );
}

// ------------------------------------------------------------------ queue
function Queue({ view, role, meta, run, write, busy }: any) {
  const isKey = role === "owner" || role === "guardian";
  const rows = view.actions as ActionRow[];
  const status = (a: ActionRow) =>
    a.done ? "Done" : a.cancelled ? "Cancelled"
    : view.now > a.eta + GRACE ? "Expired"
    : view.now >= a.eta ? "Ready to run" : `Waiting, ready ${when(a.eta)} (in ${wait(a.eta - view.now)})`;
  const open = (a: ActionRow) => !a.done && !a.cancelled && view.now <= a.eta + GRACE;
  return (
    <>
      <h2>Waiting list</h2>
      {rows.length === 0 ? <p className="sub">Nothing is waiting.</p> : (
        <table>
          <thead><tr><th>What</th><th>Status</th><th></th></tr></thead>
          <tbody>{rows.map((a) => (
            <tr key={String(a.id)}>
              <td className="mono">{describeAction(a, meta)}</td>
              <td>{status(a)}</td>
              <td>
                {open(a) && isKey && <button className="stop" disabled={busy} onClick={() => run("Cancel", write("cancel", [a.id]))}>Cancel</button>}{" "}
                {open(a) && view.now >= a.eta && !view.frozen && <button disabled={busy} onClick={() => run("Run", write("execute", [a.id]))}>Run</button>}
              </td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </>
  );
}

// ------------------------------------------------------------- recipients
function Recipients({ view, role, known, run, write, busy, isKey }: any) {
  const [a, setA] = useState("");
  return (
    <>
      <h2>Saved addresses</h2>
      <table>
        <thead><tr><th>Address</th><th>Status</th><th></th></tr></thead>
        <tbody>{view.recipients.map((r: any) => (
          <tr key={r.address}><td className="mono">{r.address}</td>
            <td>{r.activeAt > view.now ? <span className="hl y">waiting until {when(r.activeAt)}</span> : <span className="hl g">active</span>}</td>
            <td>{isKey && <button disabled={busy} onClick={() => run("Remove", write("removeRecipient", [r.address]))}>Remove</button>}</td></tr>
        ))}</tbody>
      </table>
      {role === "owner" && <>
        <label>Save a new address. It can be used after {wait(view.delay)}.</label>
        <input className="wide mono" value={a} onChange={(e) => setA(e.target.value.trim())} placeholder="0x…" />
        <AddressCheck target={a} known={known} view={view} />
        <button disabled={busy || !isAddress(a)} onClick={() => run("Save address", write("addRecipient", [a]))}>Save address</button>
      </>}
    </>
  );
}

// -------------------------------------------------------------- approvals
function Approvals({ view, meta, run, write, busy, isKey }: any) {
  if (view.approvals.length === 0) return null;
  return (
    <>
      <h2>Approvals given</h2>
      <table>
        <thead><tr><th>Token</th><th>Spender</th><th>Ends</th><th></th></tr></thead>
        <tbody>{view.approvals.map((p: any) => (
          <tr key={p.token + p.spender}><td>{meta(p.token)?.symbol ?? short(p.token)}</td><td className="mono">{short(p.spender)}</td>
            <td>{when(p.expiry)}</td>
            <td>{view.now >= p.expiry
              ? <button disabled={busy} onClick={() => run("Expire", write("expireApproval", [p.token, p.spender]))}>Clear (anyone can)</button>
              : isKey && <button disabled={busy} onClick={() => run("Revoke", write("revokeApproval", [p.token, p.spender]))}>Revoke now</button>}</td></tr>
        ))}</tbody>
      </table>
    </>
  );
}

