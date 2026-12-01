// Reads the agent's settings from the environment and builds the chain clients.
// The owner key (AGENT_KEY) stays inside this module's closure: it is never logged and never returned.
import { existsSync } from "node:fs";
import {
  createPublicClient, createWalletClient, defineChain, getAddress, http, isAddress,
  type Account, type Address, type Chain, type PublicClient, type WalletClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";

export interface Ctx {
  chain: Chain;
  pub: PublicClient;
  wallet: WalletClient;
  account: Account;           // the owner key, as a signer (the key itself is not readable from here)
  vault: Address;
  labels: Map<string, string>; // lower-case address -> name, for friendlier output (not stored on chain)
  scrub: (s: string) => string; // removes the key from any text, as a last line of defence
}

const RPC_DEFAULTS: Record<number, string> = {
  1952: "https://testrpc.xlayer.tech/terigon",
  196: "https://rpc.xlayer.tech",
  31337: "http://127.0.0.1:8546",
};
const NAMES: Record<number, string> = { 1952: "X Layer testnet", 196: "X Layer", 31337: "Local test node" };

export function chainFor(id: number, rpcUrl: string): Chain {
  return defineChain({
    id, name: NAMES[id] ?? `Chain ${id}`,
    nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 },
    rpcUrls: { default: { http: [rpcUrl] } },
  });
}

/** Loads `.env` from the current folder if there is one (Node 20.12+). Values already set win. */
export function loadDotEnv(path = ".env") {
  if (existsSync(path) && typeof (process as any).loadEnvFile === "function") (process as any).loadEnvFile(path);
}

export function makeScrubber(secret: string) {
  const bare = secret.toLowerCase().replace(/^0x/, "");
  return (s: string) => {
    if (!bare) return s;
    // case-insensitive, with or without 0x
    let out = s;
    let i = out.toLowerCase().indexOf(bare);
    while (i !== -1) {
      const start = i >= 2 && out.slice(i - 2, i).toLowerCase() === "0x" ? i - 2 : i;
      out = out.slice(0, start) + "[hidden]" + out.slice(i + bare.length);
      i = out.toLowerCase().indexOf(bare);
    }
    return out;
  };
}

export interface Settings { rpcUrl?: string; chainId: number; vault: string; agentKey: string; labels?: Record<string, string> }

export function makeCtx(s: Settings): Ctx {
  const rpcUrl = s.rpcUrl || RPC_DEFAULTS[s.chainId];
  if (!rpcUrl) throw new Error(`No RPC_URL given and no default for chain ${s.chainId}.`);
  if (!isAddress(s.vault)) throw new Error("VAULT must be the vault's 0x address.");
  const key = s.agentKey.startsWith("0x") ? s.agentKey : `0x${s.agentKey}`;
  if (!/^0x[0-9a-fA-F]{64}$/.test(key)) throw new Error("AGENT_KEY must be a 32-byte hex private key.");
  const chain = chainFor(s.chainId, rpcUrl);
  const account = privateKeyToAccount(key as `0x${string}`);
  const labels = new Map<string, string>();
  for (const [a, n] of Object.entries(s.labels ?? {})) if (isAddress(a)) labels.set(a.toLowerCase(), n);
  return {
    chain,
    pub: createPublicClient({ chain, transport: http(rpcUrl) }) as PublicClient,
    wallet: createWalletClient({ chain, transport: http(rpcUrl), account }),
    account,
    vault: getAddress(s.vault),
    labels,
    scrub: makeScrubber(key),
  };
}

/** Builds the context from environment variables: RPC_URL, CHAIN_ID, VAULT, AGENT_KEY, and optional LABELS (JSON). */
export function ctxFromEnv(env = process.env): Ctx {
  const missing = ["CHAIN_ID", "VAULT", "AGENT_KEY"].filter((k) => !env[k]);
  if (missing.length) throw new Error(`Missing settings: ${missing.join(", ")}. See agent/README.md.`);
  let labels: Record<string, string> | undefined;
  if (env.LABELS) { try { labels = JSON.parse(env.LABELS); } catch { throw new Error("LABELS must be JSON, like {\"0xabc…\":\"Acme\"}."); } }
  return makeCtx({ rpcUrl: env.RPC_URL, chainId: Number(env.CHAIN_ID), vault: env.VAULT!, agentKey: env.AGENT_KEY!, labels });
}
