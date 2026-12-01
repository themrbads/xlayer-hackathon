import { createPublicClient, createWalletClient, custom, defineChain, http } from "viem";
import { provider } from "./wallet";

export const xlayerTestnet = defineChain({
  id: 1952,
  name: "X Layer testnet",
  nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 },
  rpcUrls: { default: { http: ["https://testrpc.xlayer.tech/terigon"] } },
  blockExplorers: { default: { name: "OKLink", url: "https://www.oklink.com/x-layer-testnet" } },
});

export const xlayerMainnet = defineChain({
  id: 196,
  name: "X Layer",
  nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc.xlayer.tech"] } },
  blockExplorers: { default: { name: "OKLink", url: "https://www.oklink.com/x-layer/evm" } },
});

// Local test node, used by the end-to-end test only (open the app with ?n=31337).
export const localNode = defineChain({
  id: 31337,
  name: "Local test node",
  nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 },
  rpcUrls: { default: { http: ["http://127.0.0.1:8545"] } },
  blockExplorers: { default: { name: "none", url: "http://127.0.0.1" } },
});

export const chains = { 1952: xlayerTestnet, 196: xlayerMainnet, 31337: localNode } as const;
export type ChainId = keyof typeof chains;

export const publicFor = (id: ChainId) => createPublicClient({ chain: chains[id], transport: http() });

/** The wallet the person picked (or window.ethereum when there is only one). */
function eth() {
  const p = provider();
  if (!p) throw new Error("No wallet found. Open this page in a wallet app's browser or install a wallet extension.");
  return p;
}

export function walletFor(id: ChainId) {
  return createWalletClient({ chain: chains[id], transport: custom(eth()) });
}

export const txUrl = (id: ChainId, hash: string) => `${chains[id].blockExplorers.default.url}/tx/${hash}`;
export const addressUrl = (id: ChainId, a: string) => `${chains[id].blockExplorers.default.url}/address/${a}`;
export const chainLabel = (id: number | null) => id === null ? "an unknown network" : id === 196 ? "X Layer" : id === 1952 ? "X Layer test network" : id === 31337 ? "the local test node" : id === 1 ? "Ethereum" : `network ${id}`;

const addParams = (id: ChainId) => {
  const c = chains[id];
  return {
    chainId: "0x" + c.id.toString(16), chainName: id === 196 ? "X Layer Mainnet" : id === 1952 ? "X Layer Testnet" : c.name, nativeCurrency: c.nativeCurrency,
    rpcUrls: [...c.rpcUrls.default.http], blockExplorerUrls: [c.blockExplorers.default.url],
  };
};

/** Adds the network to the wallet (the wallet shows its own "Add network" screen). */
export const addChain = (id: ChainId) => eth().request({ method: "wallet_addEthereumChain", params: [addParams(id)] });

/** Asks the wallet to switch to the chosen network, adding it first if the wallet does not know it. */
export async function ensureChain(id: ChainId) {
  const w = eth();
  const hexId = "0x" + chains[id].id.toString(16);
  try {
    await w.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hexId }] });
  } catch (e: any) {
    const code = e?.code ?? e?.data?.originalError?.code;
    if (code !== 4902 && !/unrecognized|not added|Unknown/i.test(String(e?.message))) throw e;
    await w.request({ method: "wallet_addEthereumChain", params: [addParams(id)] });
  }
}
