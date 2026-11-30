// Runs the watcher in a loop. Settings come from the environment, never from a file in the repo:
//   RPC_URL, VAULT, APP_URL, CHAIN_ID, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_IDS (comma separated)
// Optional: START_BLOCK (first run only), INTERVAL_SECONDS (default 20), STATE_FILE (default state.json)
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { poll, type Config } from "./core";

const need = (k: string) => { const v = process.env[k]; if (!v) throw new Error(`Missing ${k}`); return v; };

const cfg: Config = {
  rpcUrl: need("RPC_URL"), vault: need("VAULT"), appUrl: need("APP_URL"), chainId: Number(need("CHAIN_ID")),
  botToken: need("TELEGRAM_BOT_TOKEN"), chatIds: need("TELEGRAM_CHAT_IDS").split(",").map((s) => s.trim()).filter(Boolean),
};
const stateFile = process.env.STATE_FILE ?? "state.json";
const every = Number(process.env.INTERVAL_SECONDS ?? 20) * 1000;

async function latestBlock() {
  const r = await fetch(cfg.rpcUrl, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }) });
  return Number(BigInt(((await r.json()) as any).result));
}

let last = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")).lastBlock
  : process.env.START_BLOCK ? Number(process.env.START_BLOCK) - 1 : await latestBlock();

console.log("watching", cfg.vault, "from block", last + 1);
for (;;) {
  try {
    const r = await poll(cfg, last);
    if (r.sent) console.log(`sent ${r.sent} message(s)`);
    last = r.lastBlock;
    writeFileSync(stateFile, JSON.stringify({ lastBlock: last }));
  } catch (e: any) {
    console.error("poll failed:", e.message); // try again next round, nothing is lost because lastBlock did not move
  }
  await new Promise((r) => setTimeout(r, every));
}
