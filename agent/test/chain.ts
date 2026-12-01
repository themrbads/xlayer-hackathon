// Test helpers: deploy a fresh vault on the test node with a throwaway agent key as the owner.
import { createRequire } from "node:module";
import { createPublicClient, createWalletClient, defineChain, getAddress, http, parseEther, zeroAddress, type Address } from "viem";
import { generatePrivateKey, privateKeyToAddress } from "viem/accounts";
import { processorAbi, processorBytecode, vaultAbi, vaultBytecode } from "../src/abi.js";
import { makeCtx } from "../src/config.js";

export const RPC = "http://127.0.0.1:8547";
export const chain = defineChain({ id: 31337, name: "Test node", nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
export const pub = createPublicClient({ chain, transport: http(RPC) });
const wallet = (account: Address) => createWalletClient({ chain, transport: http(RPC), account });
export const DELAY = 3600;

/** An address with the same first 4 and last 4 hex characters as `a`, different middle. */
export function lookalike(a: string): Address {
  const h = a.toLowerCase().slice(2);
  const mid = h.slice(4, 36).split("").map((c) => (c === "a" ? "b" : "a")).join("");
  return getAddress("0x" + h.slice(0, 4) + mid + h.slice(36));
}

export const randomAddress = () => privateKeyToAddress(generatePrivateKey());

export async function accounts() {
  const [deployer, guardian] = (await pub.request({ method: "eth_accounts" } as any)) as Address[];
  return { deployer, guardian };
}

export async function as(account: Address, fn: string, args: unknown[], vault: Address) {
  return pub.waitForTransactionReceipt({ hash: await wallet(account).writeContract({ address: vault, abi: vaultAbi, functionName: fn as any, args: args as any, chain }) });
}

export async function timeTravel(seconds: number) {
  await pub.request({ method: "evm_increaseTime", params: [seconds] } as any);
  await pub.request({ method: "evm_mine", params: [] } as any);
}

/** The standard policy circuit from contracts/circuits/policy.js, taped out on a NetlistProcessor. */
export async function deployStandardPolicy(): Promise<{ processor: Address; circuit: bigint }> {
  const { deployer } = await accounts();
  const { PRESETS, compile } = createRequire(import.meta.url)("../../contracts/circuits/policy.js");
  const c = compile(PRESETS.standard);
  const hash = await wallet(deployer).deployContract({ abi: processorAbi, bytecode: processorBytecode, chain });
  const processor = (await pub.waitForTransactionReceipt({ hash })).contractAddress!;
  const tx = await wallet(deployer).writeContract({ address: processor, abi: processorAbi, functionName: "tapeout", args: [`0x${c.netlist.toString("hex")}`, c.nIn, c.nOut], chain });
  await pub.waitForTransactionReceipt({ hash: tx });
  return { processor, circuit: 1n };
}

export async function deployVault(o: { saved?: Address[]; agentMode?: boolean; cap?: string; fund?: string; policy?: { processor: Address; circuit: bigint } } = {}) {
  const { deployer, guardian } = await accounts();
  const agentKey = generatePrivateKey();
  const agent = privateKeyToAddress(agentKey);
  await pub.waitForTransactionReceipt({ hash: await wallet(deployer).sendTransaction({ to: agent, value: parseEther("1"), chain }) });
  const hash = await wallet(deployer).deployContract({
    abi: vaultAbi, bytecode: vaultBytecode, chain,
    args: [agent, guardian, BigInt(DELAY), 7n * 86400n, [zeroAddress], [parseEther(o.cap ?? "1")], o.saved ?? [],
      o.policy?.processor ?? zeroAddress, o.policy?.circuit ?? 0n, o.agentMode ?? true],
  });
  const vault = getAddress((await pub.waitForTransactionReceipt({ hash })).contractAddress!);
  await pub.waitForTransactionReceipt({ hash: await wallet(deployer).sendTransaction({ to: vault, value: parseEther(o.fund ?? "10"), chain }) });
  const ctx = makeCtx({ rpcUrl: RPC, chainId: 31337, vault, agentKey });
  return { vault, agentKey, agent, guardian, ctx };
}
