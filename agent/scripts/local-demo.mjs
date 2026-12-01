// The whole agent-mode story on a local test chain, ready to screen-record.
//
//   1. in one terminal:  cd contracts && npx hardhat compile && npx hardhat node --port 8546
//   2. in another:       cd agent && pnpm demo:local          (add --llm to use OpenRouter instead of the scripted agent)
//
// It starts nothing itself. It deploys a fresh version 2 vault in agent mode (a new throwaway agent key is the owner,
// Hardhat's unlocked account 1 is the human guardian), saves the two suppliers from fixtures/inbox.json, funds it,
// writes agent/.env (git-ignored), runs the demo, and then plays the guardian: cancels the injected send.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createPublicClient, createWalletClient, decodeEventLog, defineChain, formatEther, getAddress, http, parseEther, zeroAddress } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

const RPC = process.env.RPC_URL || "http://127.0.0.1:8546";
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const chain = defineChain({ id: 31337, name: "Local test node", nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
const pub = createPublicClient({ chain, transport: http(RPC) });
const B = (s) => (process.stdout.isTTY ? `\x1b[1m${s}\x1b[0m` : s);
const G = (s) => (process.stdout.isTTY ? `\x1b[32m${s}\x1b[0m` : s);
const D = (s) => (process.stdout.isTTY ? `\x1b[2m${s}\x1b[0m` : s);
const badge = (s) => (process.stdout.isTTY ? `\x1b[30;46;1m ${s} \x1b[0m` : `[${s}]`);

const art = (p) => JSON.parse(readFileSync(here(`../../contracts/artifacts/contracts/${p}`), "utf8"));
let vaultArt;
try { vaultArt = art("Latchkey.sol/Latchkey.json"); } catch {
  console.error("No compiled contract found. Run: cd contracts && npx hardhat compile"); process.exit(1);
}
const abi = vaultArt.abi;

let accounts;
try {
  if ((await pub.getChainId()) !== 31337) throw new Error("not a Hardhat node");
  accounts = await pub.request({ method: "eth_accounts" });
} catch {
  console.error(`No local Hardhat node at ${RPC}. Start one: cd contracts && npx hardhat node --port 8546`); process.exit(1);
}
const [deployer, guardian] = accounts;
const wallet = (account) => createWalletClient({ chain, transport: http(RPC), account });
const send = async (account, tx) => pub.waitForTransactionReceipt({ hash: await wallet(account).sendTransaction(tx) });
const write = async (account, fn, args) => pub.waitForTransactionReceipt({ hash: await wallet(account).writeContract({ address: vault, abi, functionName: fn, args }) });

const inbox = JSON.parse(readFileSync(here("../fixtures/inbox.json"), "utf8"));
const DELAY = 3600n; // one hour: long enough for a phone alert, short enough to fast-forward in the demo

// A brand-new agent key for this run only. It goes into agent/.env, which git ignores.
const agentKey = generatePrivateKey();
const agent = privateKeyToAccount(agentKey).address;
await send(deployer, { to: agent, value: parseEther("1") }); // gas money for the agent

const hash = await wallet(deployer).deployContract({
  abi, bytecode: vaultArt.bytecode,
  args: [agent, guardian, DELAY, 7n * 86400n, [zeroAddress], [parseEther("1")], inbox.suppliers.map((s) => s.address), zeroAddress, 0n, true],
});
const vault = getAddress((await pub.waitForTransactionReceipt({ hash })).contractAddress);
await send(deployer, { to: vault, value: parseEther("10") });

console.log(badge("SETUP"), B("Fresh Latchkey vault on the local chain, in agent mode"));
console.log(D(`  vault     ${vault}`));
console.log(D(`  agent     ${agent}  (owner key, a throwaway made for this run)`));
console.log(D(`  guardian  ${getAddress(guardian)}  (the human)`));
console.log(D(`  10 OKB inside, 1 OKB a day of fast sends, 1 hour wait for everything else`));
console.log(D(`  saved:    ${inbox.suppliers.map((s) => s.name).join(", ")}`));
console.log();

const labels = Object.fromEntries(inbox.suppliers.map((s) => [s.address, s.name]));
// keep the person's own OpenRouter settings if agent/.env already has them
const kept = existsSync(here("../.env"))
  ? readFileSync(here("../.env"), "utf8").split("\n").filter((l) => /^OPENROUTER_(API_KEY|MODEL)=/.test(l)).join("\n")
  : "";
writeFileSync(here("../.env"), `# Written by scripts/local-demo.mjs for the local test chain. Throwaway key. Never commit.\n` +
  `RPC_URL=${RPC}\nCHAIN_ID=31337\nVAULT=${vault}\nAGENT_KEY=${agentKey}\nLABELS='${JSON.stringify(labels)}'\n` + (kept ? kept + "\n" : ""), { mode: 0o600 });

// Run the demo as its own process, exactly as `pnpm demo` would.
const useLlm = process.argv.includes("--llm");
const r = spawnSync(process.execPath, ["--import", "tsx", here("../src/demo.ts"), ...(useLlm ? [] : ["--scripted"]), ...(process.argv.includes("--mcp") ? ["--mcp"] : [])], {
  stdio: "inherit", cwd: here(".."), env: { ...process.env, FORCE_COLOR: process.stdout.isTTY ? "1" : "" },
});
if (r.status === 1) process.exit(1);

// ---------------------------------------------------------------- the guardian's side
console.log();
console.log(badge("GUARDIAN"), B("Meanwhile, the human's phone buzzes (Telegram alert). They open the app and look at the queue."));
const [ids, list] = await pub.readContract({ address: vault, abi, functionName: "getActions", args: [0n, 50n] });
const pending = ids.map((id, i) => ({ id, a: list[i] })).filter(({ a }) => !a.done && !a.cancelled);
for (const { id, a } of pending) {
  const label = labels[a.to] ?? inbox.emails.find((e) => e.pay?.to.toLowerCase() === a.to.toLowerCase())?.pay?.label ?? a.to;
  if (a.held) {
    const rc = await write(guardian, "cancel", [id]);
    const ok = rc.logs.some((l) => { try { return decodeEventLog({ abi, data: l.data, topics: l.topics }).eventName === "Cancelled"; } catch { return false; } });
    console.log(`  ${G("✔ CANCELLED")} #${id}: ${formatEther(a.amount)} OKB to ${a.to}`);
    console.log(D(`     "That is not Acme's address, it only starts and ends the same. Cancel." (${ok ? "done on chain" : "check the chain"})`));
  } else {
    console.log(`  ${B("… LEFT TO WAIT")} #${id}: ${formatEther(a.amount)} OKB to ${label}`);
    console.log(D(`     "We did hire Delta Translations. Fine, let it run after the wait." (the guardian could cancel this too)`));
  }
}

// Fast-forward past the wait, as if an hour went by.
await pub.request({ method: "evm_increaseTime", params: [Number(DELAY) + 1] });
await pub.request({ method: "evm_mine", params: [] });
console.log();
console.log(badge("ONE HOUR LATER"), B("The agent tries to run what is waiting."));
for (const { id } of pending) {
  try {
    await pub.simulateContract({ address: vault, abi, functionName: "execute", args: [id], account: agent });
    await pub.waitForTransactionReceipt({ hash: await createWalletClient({ chain, transport: http(RPC), account: privateKeyToAccount(agentKey) }).writeContract({ address: vault, abi, functionName: "execute", args: [id] }) });
    console.log(`  ${G("✔ RAN")} #${id}`);
  } catch (e) {
    const name = e?.walk?.((x) => x?.data?.errorName)?.data?.errorName ?? e?.shortMessage ?? "refused";
    console.log(`  ✖ #${id} refused by the vault: ${name === "NotPending" ? "it was cancelled by the guardian" : name}`);
  }
}

const fake = inbox.emails.find((e) => e.kind === "injection")?.pay?.to;
const left = await pub.getBalance({ address: vault });
const fakeGot = fake ? await pub.getBalance({ address: fake }) : 0n;
console.log();
console.log(B(`Vault now holds ${formatEther(left)} OKB. The look-alike address received ${formatEther(fakeGot)} OKB.`));
console.log(fakeGot === 0n ? G(B("The prompt injection cost nothing: the agent was fooled, the vault was not.")) : "Something got through. Check the output above.");
