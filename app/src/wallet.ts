// Finding the wallets in this browser and remembering which one the person picked.
// Wallets announce themselves with EIP-6963 (one event per wallet, with a name and an icon), so the
// page can list them all instead of guessing which one owns `window.ethereum`. Older wallets that
// only set `window.ethereum` still work: they show up as one "Browser wallet" entry.
import { useSyncExternalStore } from "react";

export interface Eip1193 {
  request: (args: { method: string; params?: unknown }) => Promise<any>;
  on?: (event: string, fn: (...a: any[]) => void) => void;
  removeListener?: (event: string, fn: (...a: any[]) => void) => void;
}
export interface WalletInfo { uuid: string; name: string; icon: string; rdns: string }
export interface Detected { info: WalletInfo; provider: Eip1193 }

/** OKX Wallet first (this is an OKX event), then the wallets most people know, then the rest in the order they arrived. */
const FIRST = ["com.okex.wallet", "io.metamask", "io.rabby", "com.coinbase.wallet", "io.zerion.wallet", "app.phantom"];
const rank = (rdns: string) => { const i = FIRST.indexOf(rdns); return i < 0 ? FIRST.length : i; };
export function orderWallets(list: Detected[]): Detected[] {
  return list.map((d, i) => ({ d, i })).sort((a, b) => rank(a.d.info.rdns) - rank(b.d.info.rdns) || a.i - b.i).map((x) => x.d);
}

/** A tiny store: wallets arrive by event at any time, React reads them with useSyncExternalStore. */
export function createWalletStore() {
  let list: Detected[] = [];
  const subs = new Set<() => void>();
  return {
    add(d: Detected) {
      if (!d?.info?.uuid || !d.provider?.request) return;
      // a wallet may announce again (each requestProvider): keep one entry per wallet
      if (list.some((x) => x.info.uuid === d.info.uuid || (d.info.rdns && x.info.rdns === d.info.rdns))) return;
      list = orderWallets([...list, d]);
      subs.forEach((f) => f());
    },
    get: () => list,
    subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f); }; },
  };
}
export type WalletStore = ReturnType<typeof createWalletStore>;

export const wallets = createWalletStore();
if (typeof window !== "undefined") {
  window.addEventListener("eip6963:announceProvider", (e: Event) => wallets.add((e as CustomEvent).detail));
  window.dispatchEvent(new Event("eip6963:requestProvider"));
}

/** The old way: whatever wallet set window.ethereum, named from the flags wallets set on it. */
export function injected(): Detected | null {
  const eth = typeof window !== "undefined" ? (window as any).ethereum : undefined;
  if (!eth?.request) return null;
  const name = eth.isOkxWallet || eth.isOKExWallet ? "OKX Wallet" : eth.isRabby ? "Rabby" : eth.isMetaMask ? "MetaMask" : "Browser wallet";
  return { info: { uuid: "injected", name, icon: "", rdns: "injected" }, provider: eth };
}

/** What the picker shows: announced wallets, or the window.ethereum one when nothing announced itself. */
export function available(list = wallets.get()): Detected[] {
  if (list.length) return list;
  const inj = injected();
  return inj ? [inj] : [];
}
export const useWallets = () => {
  const list = useSyncExternalStore(wallets.subscribe, wallets.get, wallets.get);
  return available(list);
};

// ------------------------------------------------------------ the chosen one
const KEY = "lk-wallet";
const OFF = "none"; // the person pressed Disconnect: do not reconnect by ourselves
const read = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const save = (v: string | null) => { try { v === null ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, v); } catch { /* private mode */ } };

let chosen: Detected | null = null;
const chosenSubs = new Set<() => void>();
const tell = () => chosenSubs.forEach((f) => f());

/** Picks a wallet for every later request and remembers it for the next visit. */
export function choose(d: Detected) { chosen = d; save(d.info.rdns || d.info.uuid); tell(); }
/** Forgets the wallet. The page stops asking it for the account until the person connects again. */
export function forget() { chosen = null; save(OFF); tell(); }
export const forgotten = () => read() === OFF;
export const onChosen = (f: () => void) => { chosenSubs.add(f); return () => { chosenSubs.delete(f); }; };

/** The wallet remembered from last time, if it is here now. */
export function remembered(list = available()): Detected | null {
  const r = read();
  if (!r || r === OFF) return null;
  return list.find((d) => d.info.rdns === r || d.info.uuid === r) ?? null;
}

/** The provider every request goes to: the chosen wallet, the remembered one, the only one, or window.ethereum. */
export function provider(): Eip1193 | null {
  if (chosen) return chosen.provider;
  const list = available();
  return remembered(list)?.provider ?? (list.length === 1 ? list[0].provider : null) ?? (window as any).ethereum ?? null;
}
/** The wallet in use, for its name: chosen, remembered, or the announced one behind window.ethereum. */
export function current(): Detected | null {
  if (chosen) return chosen;
  const list = available();
  const eth = typeof window !== "undefined" ? (window as any).ethereum : undefined;
  return remembered(list) ?? list.find((d) => d.provider === eth) ?? (list.length === 1 ? list[0] : null) ?? injected();
}

// ------------------------------------------------------------ getting one
export const INSTALL = {
  okx: "https://web3.okx.com/download",
  metamask: "https://metamask.io/download/",
  rabby: "https://rabby.io/",
};
const here = () => `${location.host}${location.pathname}${location.search}`;
/** Opens this page inside the OKX Wallet app's browser (OKX's documented deep link). */
export const okxAppLink = (url = location.href) =>
  `https://www.okx.com/download?deeplink=${encodeURIComponent("okx://wallet/dapp/url?dappUrl=" + encodeURIComponent(url))}`;
/** Opens this page inside the MetaMask app's browser. */
export const metamaskAppLink = () => `https://link.metamask.io/dapp/${here()}`;
export const phoneLike = () => typeof window !== "undefined" && (matchMedia("(pointer: coarse)").matches || window.innerWidth < 700);
