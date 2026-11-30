import { useCallback, useEffect, useMemo, useState } from "react";
import { getAddress, type Address } from "viem";
import { chains, ensureChain, publicFor, walletFor, type ChainId } from "./chain";
import { VaultContext, type Tab } from "./ctx";
import { useChainNow, useVault } from "./useVault";
import { friendly } from "./errors";
import { NATIVE, short, type TokenMeta } from "./words";
import type { Role } from "./types";
import { vaultAbi } from "./vault";
import { Badge, Banner, Button, Select, Skeleton, Tabs, ThemeToggle, ToastProvider, useToast } from "./ui/components";
import { Mark } from "./ui/icons";
import { Create } from "./screens/Create";
import { Home } from "./screens/Home";
import { Send } from "./screens/Send";
import { Approvals } from "./screens/Approvals";
import { People } from "./screens/People";
import { Activity } from "./screens/Activity";
import { Rules } from "./screens/Rules";
import "./app.css";

const params = new URLSearchParams(location.search);
const tabs0: Tab[] = ["home", "send", "approvals", "people", "activity", "rules"];
const startTab = tabs0.find((t) => t === params.get("tab")) ?? "home"; // lets the landing page link straight to a tab
const pickChain = (): ChainId => (Number(params.get("n")) === 196 ? 196 : Number(params.get("n")) === 31337 ? 31337 : 1952);

export default function App() {
  return <ToastProvider><Shell /></ToastProvider>;
}

function Shell() {
  const toast = useToast();
  const [chainId, setChainId] = useState<ChainId>(pickChain());
  const [vault, setVault] = useState<Address | "">((params.get("v") as Address) || "");
  const [fromBlock, setFromBlock] = useState<bigint>(BigInt(params.get("b") || 0));
  const [account, setAccount] = useState<Address | "">("");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>(startTab);
  const client = useMemo(() => publicFor(chainId), [chainId]);
  const { view, error, reload } = useVault(client, vault, fromBlock);
  const now = useChainNow(view);
  const explorer = chains[chainId].blockExplorers.default.url;

  // wallet
  const connect = useCallback(async () => {
    try { await ensureChain(chainId); const [a] = await walletFor(chainId).requestAddresses(); setAccount(getAddress(a)); }
    catch (e: any) { toast("danger", friendly(e)); }
  }, [chainId, toast]);
  useEffect(() => {
    const eth = (window as any).ethereum; if (!eth) return;
    const onAcc = (a: string[]) => setAccount(a[0] ? getAddress(a[0]) : "");
    eth.request({ method: "eth_accounts" }).then(onAcc).catch(() => {});
    eth.on?.("accountsChanged", onAcc);
    return () => eth.removeListener?.("accountsChanged", onAcc);
  }, []);

  const role: Role = !view || !account ? "visitor" : account.toLowerCase() === view.owner.toLowerCase() ? "owner" : account.toLowerCase() === view.guardian.toLowerCase() ? "guardian" : "visitor";
  const meta = useCallback((t: string): TokenMeta | undefined => view?.tokens[t] ?? (t === NATIVE ? { symbol: "OKB", decimals: 18 } : undefined), [view]);
  const known = useMemo(() => view ? [...new Set([...view.recipients.map((r) => r.address), ...view.counterparties])] : [], [view]);

  // writes: wallet prompt, wait for the block, say what happened in plain words
  const run = useCallback(async (label: string, fn: () => Promise<`0x${string}`>) => {
    setBusy(true);
    try {
      await ensureChain(chainId);
      const hash = await fn();
      await client.waitForTransactionReceipt({ hash });
      toast("safe", `${label} done.`, `${explorer}/tx/${hash}`);
      await reload();
      return true;
    } catch (e: any) { toast("danger", `${label} did not go through. ${friendly(e)}`); return false; }
    finally { setBusy(false); }
  }, [chainId, client, explorer, reload, toast]);
  const write = useCallback((functionName: string, args: any[], value?: bigint) => () =>
    walletFor(chainId).writeContract({ address: vault as Address, abi: vaultAbi, functionName: functionName as any, args: args as any, account: account as Address, chain: chains[chainId], value } as any), [chainId, vault, account]);

  const open = (a: Address, b: bigint) => { setVault(a); setFromBlock(b); setTab("home"); history.replaceState(null, "", `?v=${a}&b=${b}&n=${chainId}`); };
  const leave = () => { setVault(""); history.replaceState(null, "", location.pathname); };

  const waiting = view ? view.actions.filter((a) => !a.done && !a.cancelled && now <= a.eta + 7 * 24 * 3600).length : 0;
  const tabs = [
    { id: "home" as Tab, label: "Overview", count: waiting },
    ...(role !== "guardian" ? [{ id: "send" as Tab, label: "Send" }, { id: "approvals" as Tab, label: "Approvals" }] : [{ id: "approvals" as Tab, label: "Approvals" }]),
    { id: "people" as Tab, label: "Saved addresses" },
    { id: "activity" as Tab, label: "Activity" },
    { id: "rules" as Tab, label: "Keys and rules" },
  ];

  return (
    <div className="lk-app">
      <a className="lk-skip" href="#main">Skip to content</a>
      <header className="lk-top">
        <a className="lk-brand" href="../" aria-label="Latchkey home"><Mark size={30} /><span>Latchkey</span></a>
        <div className="lk-top-r">
          <Select aria-label="Network" value={chainId} onChange={(e) => { setChainId(Number(e.target.value) as ChainId); leave(); }}>
            <option value={1952}>X Layer test network</option>
            <option value={196}>X Layer mainnet</option>
          </Select>
          {account
            ? <span className="lk-acct"><code>{short(account)}</code>{view && <Badge tone={role === "visitor" ? "neutral" : role === "owner" ? "safe" : "guard"}>{role === "visitor" ? "not a key" : role}</Badge>}</span>
            : <Button size="sm" variant="secondary" icon="user" onClick={connect}>Connect wallet</Button>}
          <ThemeToggle />
        </div>
      </header>

      <main id="main" className="lk-main">
        {chainId === 196 && <Banner tone="danger" title="Real money. Unaudited code.">Use small amounts only.</Banner>}
        {chainId === 1952 && vault && <p className="lk-net"><Badge tone="wait">Test network</Badge> <span>Free test coins. Nothing here has real value.</span></p>}

        {!vault && <Create chainId={chainId} account={account} connect={connect} client={client} onOpen={open} />}

        {vault && !view && !error && <div className="lk-stack" role="status" aria-live="polite"><p className="lk-net">Reading the vault from the chain. The first visit takes a few seconds.</p><Skeleton h={120} /><Skeleton h={180} /><Skeleton h={90} /></div>}
        {vault && !view && error && <Banner tone="danger" title="Could not read this vault" action={<Button size="sm" variant="secondary" onClick={leave}>Back</Button>}>{error}</Banner>}

        {vault && view && (
          <VaultContext.Provider value={{ chainId, client, vault, view, role, account, now, busy, explorer, known, run, write, meta, connect, go: setTab, fromBlock }}>
            <div className="lk-vaulthead">
              <div><span className="lk-eyebrow">Vault</span><code>{short(vault)}</code></div>
              <Button size="sm" variant="ghost" onClick={leave}>Switch vault</Button>
            </div>
            {role === "visitor" && <Banner tone="neutral" title="You are looking, not holding a key" action={!account ? <Button size="sm" onClick={connect}>Connect wallet</Button> : undefined}>Connect the owner's or the guardian's wallet to act.</Banner>}
            <Tabs label="Sections" tabs={tabs} value={tab} onChange={setTab} />
            <div className="lk-pane" key={tab}>
              {tab === "home" && <Home />}
              {tab === "send" && <Send />}
              {tab === "approvals" && <Approvals />}
              {tab === "people" && <People />}
              {tab === "activity" && <Activity />}
              {tab === "rules" && <Rules />}
            </div>
          </VaultContext.Provider>
        )}
      </main>

      <footer className="lk-foot">
        <span>Unaudited. Built for the X Layer TapeOut Accelerate hackathon.</span>
        <span><a href="../">Home</a> · <a href="../design/">Design system</a> · <a href="https://github.com/themrbads/xlayer-hackathon">Code</a></span>
      </footer>
    </div>
  );
}
