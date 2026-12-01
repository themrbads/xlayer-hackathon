// Starts a private Hardhat node for the tests (port 8547, so it does not clash with a demo node on 8546).
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const TEST_RPC = "http://127.0.0.1:8547";
let node: ChildProcess | undefined;

async function up() {
  try {
    const r = await fetch(TEST_RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }) });
    return r.ok;
  } catch { return false; }
}

export async function setup() {
  if (await up()) return; // someone already runs one
  const contracts = fileURLToPath(new URL("../../contracts/", import.meta.url));
  const bin = `${contracts}node_modules/.bin/hardhat`;
  if (!existsSync(bin)) throw new Error("Tests need the contracts' Hardhat: cd contracts && pnpm install && npx hardhat compile");
  node = spawn(bin, ["node", "--port", "8547"], { cwd: contracts, stdio: "ignore" });
  for (let i = 0; i < 120; i++) { if (await up()) return; await new Promise((r) => setTimeout(r, 500)); }
  throw new Error("The Hardhat node did not start.");
}

export async function teardown() { node?.kill(); }
