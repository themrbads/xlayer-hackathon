import { useCallback, useEffect, useMemo, useState } from "react";
import { getAddress, type Address } from "viem";
import { addChain, chainLabel, chains, ensureChain, publicFor, txUrl, walletFor, type ChainId } from "./chain";
import { VaultContext, type Tab } from "./ctx";
import { useVault } from "./useVault";
import { chainNow, useClock } from "./clock";
import { friendly, reason } from "./errors";
import { NATIVE, short, type TokenMeta } from "./words";
import type { Role } from "./types";
import { vaultAbi } from "./vault";
import { Banner, BottomBar, Button, FiatCtx, Identicon, Modal, NetworkBadge, Reveal, Skeleton, Tabs, ThemeToggle, ToastProvider, useToast, useToasts } from "./ui/components";
import { Icon, Mark, type IconName } from "./ui/icons";
import { useNames } from "./names";
import { ViewOnly } from "./screens/ConnectHelp";
import { AccountButton, WalletPicker } from "./screens/Wallet";
import { available, choose, current, forget, forgotten, onChosen, provider, useWallets, type Detected } from "./wallet";
import { useOkbPrice } from "./fiat";
import { Create } from "./screens/Create";
import { Home } from "./screens/Home";
import { Send } from "./screens/Send";
import { Approvals } from "./screens/Approvals";
import { People } from "./screens/People";
import { Activity } from "./screens/Activity";
import { Rules } from "./screens/Rules";
import { Agent } from "./screens/Agent";
import "./app.css";

const params = new URLSearchParams(location.search);
const tabs0: Tab[] = ["home", "send", "approvals", "people", "activity", "agent", "rules"];
const startTab = tabs0.find((t) => t === params.get("tab")) ?? "home"; // lets the landing page link straight to a tab
const chainName = chainLabel;
const GRACE = 7 * 24 * 3600; // a waiting item can be finished for 7 days after its wait
const pickChain = (): ChainId => (Number(params.get("n")) === 196 ? 196 : Number(params.get("n")) === 31337 ? 31337 : 1952);

export default function App() {
  return <ToastProvider><Shell /></ToastProvider>;
}

function Shell() {
  const toast = useToast();
  const toasts = useToasts();
  const [chainId, setChainId] = useState<ChainId>(pickChain());
  const [vault, setVault] = useState<Address | "">((params.get("v") as Address) || "");
  const [fromBlock, setFromBlock] = useState<bigint>(BigInt(params.get("b") || 0));
  const [account, setAccount] = useState<Address | "">("");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>(startTab);
  const [more, setMore] = useState(false);
  const [walletChain, setWalletChain] = useState<number | null>(null);
  const client = useMemo(() => publicFor(chainId), [chainId]);
  const { view, error, reload } = useVault(client, vault, fromBlock);
  // "now" for the screens' logic changes only when something on screen flips (a wait ends, an address gets
  // ready, an approval or a waiting item expires); countdowns tick on their own (see clock.ts)
  const marks = useMemo(() => view ? [
    ...view.actions.flatMap((a) => [a.eta, a.eta + GRACE + 1]), ...view.recipients.map((r) => r.activeAt), ...view.approvals.map((p) => p.expiry),
  ] : [], [view]);
  const crossed = useClock((n) => marks.reduce((k, t) => k + (t <= n ? 1 : 0), 0));
  const now = useMemo(() => chainNow(), [crossed, view]); // eslint-disable-line react-hooks/exhaustive-deps
  const explorer = chains[chainId].blockExplorers.default.url;

  // wallet: the picker lists every wallet in the browser; the chosen one is used for everything after
  const list = useWallets();
  const [picker, setPicker] = useState(false);
  const [picked, setPicked] = useState(0); // bumps when a wallet is chosen or forgotten, so the listeners move to it
  useEffect(() => onChosen(() => setPicked((n) => n + 1)), []);
  const connectWith = useCallback(async (d: Detected) => {
    setPicker(false);
    choose(d);
    try { await ensureChain(chainId); const [a] = await walletFor(chainId).requestAddresses(); setAccount(getAddress(a)); }
    catch (e: any) { toast(reason(e) === "rejected" ? "neutral" : "danger", friendly(e)); }
  }, [chainId, toast]);
  const connect = useCallback(() => {
    const found = available();
    if (found.length === 1 && !forgotten()) void connectWith(found[0]);
    else setPicker(true);
  }, [connectWith]);
  const disconnect = useCallback(() => {
    const p = provider();
    p?.request({ method: "wallet_revokePermissions", params: [{ eth_accounts: {} }] }).catch(() => {}); // wallets that support it forget this page too
    forget(); setAccount(""); setWalletChain(null);
    toast("neutral", "Disconnected. Your wallet is no longer linked to this page.");
  }, [toast]);
  const walletKey = list.map((d) => d.info.uuid).join();
  useEffect(() => {
    const eth = provider(); if (!eth) return;
    const onAcc = (a: string[]) => setAccount(a?.[0] && !forgotten() ? getAddress(a[0]) : "");
    const onChain = (c: string) => setWalletChain(Number(c));
    if (!forgotten()) eth.request({ method: "eth_accounts" }).then(onAcc).catch(() => {});
    eth.request({ method: "eth_chainId" }).then(onChain).catch(() => {});
    eth.on?.("accountsChanged", onAcc);
    eth.on?.("chainChanged", onChain);
    return () => { eth.removeListener?.("accountsChanged", onAcc); eth.removeListener?.("chainChanged", onChain); };
  }, [picked, walletKey]);
  const price = useOkbPrice(chainId === 196);

  const role: Role = !view || !account ? "visitor" : account.toLowerCase() === view.owner.toLowerCase() ? "owner" : account.toLowerCase() === view.guardian.toLowerCase() ? "guardian" : "visitor";
  const meta = useCallback((t: string): TokenMeta | undefined => view?.tokens[t] ?? (t === NATIVE ? { symbol: "OKB", decimals: 18 } : undefined), [view]);
  const known = useMemo(() => view ? [...new Set([...view.recipients.map((r) => r.address), ...view.counterparties])] : [], [view]);

  // writes: the same steps every wallet app shows. Confirm in your wallet, submitted (with the explorer link),
  // then confirmed or failed in plain words. Every write in the app goes through here.
  const run = useCallback(async (label: string, fn: () => Promise<`0x${string}`>, words?: { done?: string }) => {
    setBusy(true);
    const id = toasts.show({ tone: "neutral", spin: true, sticky: true, title: "Confirm in your wallet", text: `${label}: check the details in your wallet, then confirm.` });
    let href: string | undefined;
    try {
      await ensureChain(chainId);
      const hash = await fn();
      href = chainId === 31337 ? undefined : txUrl(chainId, hash);
      toasts.update(id, { tone: "neutral", spin: true, sticky: true, title: "Submitted", text: `${label} is on its way. Waiting for the network to confirm it.`, href });
      const receipt = await client.waitForTransactionReceipt({ hash });
      if (receipt.status === "reverted") throw new Error("The network refused it, so nothing changed. Reload and check the vault, then try again.");
      toasts.update(id, { tone: "safe", title: "Confirmed", text: words?.done ?? `${label} done.`, href });
      await reload();
      return true;
    } catch (e: any) {
      const cancelled = reason(e) === "rejected";
      toasts.update(id, { tone: cancelled ? "neutral" : "danger", title: cancelled ? "Cancelled" : "Failed", text: `${label} did not go through. ${friendly(e)}`, href });
      return false;
    }
    finally { setBusy(false); }
  }, [chainId, client, reload, toasts]);
  const write = useCallback((functionName: string, args: any[], value?: bigint) => () =>
    walletFor(chainId).writeContract({ address: vault as Address, abi: vaultAbi, functionName: functionName as any, args: args as any, account: account as Address, chain: chains[chainId], value } as any), [chainId, vault, account]);

  const names = useNames(vault);
  const invite = `${location.origin}${location.pathname}?v=${vault}&b=${fromBlock}&n=${chainId}`;
  const open = (a: Address, b: bigint) => { setVault(a); setFromBlock(b); setTab("home"); history.replaceState(null, "", `?v=${a}&b=${b}&n=${chainId}`); };
  const leave = () => { setVault(""); history.replaceState(null, "", location.pathname); };

  const waiting = view ? view.actions.filter((a) => !a.done && !a.cancelled && now <= a.eta + GRACE).length : 0;
  const tabs = [
    { id: "home" as Tab, label: "Overview", count: waiting },
    ...(role !== "guardian" ? [{ id: "send" as Tab, label: "Send" }, { id: "approvals" as Tab, label: "Approvals" }] : [{ id: "approvals" as Tab, label: "Approvals" }]),
    { id: "people" as Tab, label: "Saved addresses" },
    { id: "activity" as Tab, label: "Activity" },
    ...(view?.agent ? [{ id: "agent" as Tab, label: "Agent" }] : []),
    { id: "rules" as Tab, label: "Keys and rules" },
  ];
  // phone bar: the few things people do. The guardian has no Send. Everything else sits under More.
  const bar: { id: Tab | "more"; label: string; icon: IconName; count?: number }[] = [
    { id: "home", label: "Overview", icon: "home", count: waiting },
    ...(role === "owner" ? [{ id: "send" as Tab, label: "Send", icon: "send" as IconName }] : []),
    { id: "approvals", label: "Approvals", icon: "key" },
    { id: "more", label: "More", icon: "more" },
  ];
  const inMore = tab === "people" || tab === "activity" || tab === "agent" || tab === "rules";
  const goTab = useCallback((t: Tab) => { setTab(t); setMore(false); window.scrollTo({ top: 0 }); }, []);
  const test = chainId !== 196;
  const fiat = useMemo(() => ({ price, test }), [price, test]);
  const wrongNet = !!account && walletChain !== null && walletChain !== chainId;
  // one value for every screen, rebuilt only when something in it changes (not on every clock tick)
  const ctx = useMemo(() => (view && vault ? { chainId, client, vault, view, role, account, now, busy, explorer, known, run, write, meta, connect, go: goTab, fromBlock, names, invite } : null),
    [chainId, client, vault, view, role, account, now, busy, explorer, known, run, write, meta, connect, goTab, fromBlock, names, invite]);

  return (
    <FiatCtx.Provider value={fiat}>
    <div className="lk-app">
      <a className="lk-skip" href="#main">Skip to content</a>
      <header className="lk-top">
        <a className="lk-brand" href="../" aria-label="Latchkey home"><Mark size={30} /><span>Latchkey</span></a>
        <div className="lk-top-r">
          {/* the badge shows the network; the real (invisible) select on top of it does the picking */}
          <span className="lk-netsel">
            <NetworkBadge chainId={chainId} />
            <Icon name="chevron" size={14} className="lk-netsel-chev" />
            <select aria-label="Network" value={chainId} onChange={(e) => { setChainId(Number(e.target.value) as ChainId); leave(); }}>
              <option value={1952}>X Layer testnet</option>
              <option value={196}>X Layer mainnet: real money, unaudited</option>
              {chainId === 31337 && <option value={31337}>Local node</option>}
            </select>
          </span>
          {account
            ? <AccountButton account={account} wallet={current()} walletChain={walletChain} chainId={chainId} explorer={explorer}
                role={view ? { label: role === "visitor" ? "not a key" : role, tone: role === "visitor" ? "neutral" : role === "owner" ? "safe" : "guard" } : undefined}
                onSwitch={() => setPicker(true)} onDisconnect={disconnect}
                onAddChain={() => addChain(chainId).then(() => toast("safe", `${chainName(chainId)} is in your wallet.`)).catch((e: any) => toast(reason(e) === "rejected" ? "neutral" : "danger", friendly(e)))} />
            : <Button size="sm" variant="primary" icon="wallet" onClick={connect}>Connect wallet</Button>}
          <ThemeToggle />
        </div>
      </header>

      <main id="main" className="lk-main">
        {/* one slim line: which network (test money or real money), and which vault is open */}
        <div className="lk-ctx">
          {test
            ? <p className="lk-netpill" title="Coins on a test network have no value. Nothing here is real."><Icon name="info" size={14} /><b>Test network</b><span>· coins have no value</span></p>
            : <p className="lk-netpill lk-netpill-live" title="Real money, unaudited code. Use small amounts and check every address."><Icon name="warn" size={14} /><b>Real money</b><span>· unaudited, use small amounts</span></p>}
          {vault && (
            <span className="lk-ctx-vault">
              <span className="lk-sr">Vault </span>
              <Identicon address={vault} size={18} /><code title={vault}>{short(vault)}</code>
              {/^https:/.test(explorer) && <a href={`${explorer}/address/${vault}`} target="_blank" rel="noreferrer" aria-label="Open the vault on OKLink"><Icon name="external" size={14} /></a>}
              <Button size="sm" variant="ghost" onClick={leave}>Switch vault</Button>
            </span>
          )}
        </div>
        <Reveal show={wrongNet}>
          <div className="lk-strip" role="status">
            <span><b>Wrong network.</b> This vault lives on {chainName(chainId)}. Your wallet is on {chainName(walletChain)}.</span>
            <Button size="sm" icon="swap" onClick={() => ensureChain(chainId).catch((e: any) => toast("danger", friendly(e)))}>Switch to {chainName(chainId)}</Button>
          </div>
        </Reveal>

        {!vault && <Create chainId={chainId} account={account} connect={connect} client={client} onOpen={open} />}

        {vault && !view && !error && <div className="lk-stack" role="status" aria-live="polite"><p className="lk-net lk-later">Reading the vault from the chain. The first visit takes a few seconds.</p><Skeleton h={120} /><Skeleton h={180} /><Skeleton h={90} /></div>}
        {vault && !view && error && <Banner tone="danger" title="Could not read this vault" action={<Button size="sm" variant="secondary" onClick={leave}>Back</Button>}>{error}</Banner>}

        {vault && view && (
          <VaultContext.Provider value={ctx!}>
            <Reveal show={role === "guardian"}>
              <p className="lk-role lk-role-guard" role="status">
                <Icon name="shield" size={16} />
                <span className="lk-role-tx"><b>You are the guardian</b> <span>Vault of {short(view.owner)}. You can stop a send or freeze it, but you can't send.</span></span>
              </p>
            </Reveal>
            <Reveal show={role === "visitor"}><ViewOnly account={account} connect={connect} /></Reveal>
            <Tabs label="Sections" tabs={tabs} value={tab} onChange={goTab} />
            <div className="lk-pane" key={tab}>
              {tab === "home" && <Home />}
              {tab === "send" && <Send />}
              {tab === "approvals" && <Approvals />}
              {tab === "people" && <People />}
              {tab === "activity" && <Activity />}
              {tab === "agent" && <Agent />}
              {tab === "rules" && <Rules />}
            </div>
            <BottomBar label="Sections" value={inMore ? "more" : tab} items={bar}
              onChange={(id) => (id === "more" ? setMore(true) : goTab(id))} />
            <Modal open={more} onClose={() => setMore(false)} title="More">
              <div className="lk-more">
                {([["people", "Saved addresses", "user"], ["activity", "Activity", "list"], ...(view.agent ? [["agent", "AI agent", "bot"]] : []), ["rules", "Keys and rules", "key"]] as [Tab, string, IconName][]).map(([id, label, icon]) => (
                  <button key={id} onClick={() => goTab(id)}><Icon name={icon} size={20} />{label}<Icon name="chevron" size={18} /></button>
                ))}
              </div>
            </Modal>
          </VaultContext.Provider>
        )}
      </main>
      <WalletPicker open={picker} onClose={() => setPicker(false)} onPick={connectWith} />

      <footer className="lk-foot">
        <span>Unaudited. Built for the X Layer TapeOut Accelerate hackathon.</span>
        <span><a href="../">Home</a> · <a href="../design/">Design system</a> · <a href="https://github.com/themrbads/xlayer-hackathon">Code</a></span>
      </footer>
    </div>
    </FiatCtx.Provider>
  );
}
