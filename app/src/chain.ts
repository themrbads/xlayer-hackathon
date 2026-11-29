import { createPublicClient, createWalletClient, custom, defineChain, http } from "viem";

export const xlayerTestnet = defineChain({
  id: 1952,
  name: "X Layer testnet",
  nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 },
  rpcUrls: { default: { http: ["https://testrpc.xlayer.tech/terigon"] } },
  blockExplorers: { default: { name: "OKLink", url: "https://www.oklink.com/xlayer-test" } },
});

export const xlayerMainnet = defineChain({
  id: 196,
  name: "X Layer",
  nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc.xlayer.tech"] } },
  blockExplorers: { default: { name: "OKLink", url: "https://www.oklink.com/xlayer" } },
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

export function walletFor(id: ChainId) {
  const eth = (window as any).ethereum;
  if (!eth) throw new Error("No wallet found. Open this page in a wallet app's browser or install a wallet extension.");
  return createWalletClient({ chain: chains[id], transport: custom(eth) });
}

/** Asks the wallet to switch to the chosen network, adding it first if the wallet does not know it. */
export async function ensureChain(id: ChainId) {
  const eth = (window as any).ethereum;
  const c = chains[id];
  const hexId = "0x" + c.id.toString(16);
  try {
    await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hexId }] });
  } catch (e: any) {
    if (e?.code !== 4902 && !/unrecognized|not added|Unknown/i.test(String(e?.message))) throw e;
    await eth.request({
      method: "wallet_addEthereumChain",
      params: [{
        chainId: hexId, chainName: c.name, nativeCurrency: c.nativeCurrency,
        rpcUrls: [...c.rpcUrls.default.http], blockExplorerUrls: [c.blockExplorers.default.url],
      }],
    });
  }
}
