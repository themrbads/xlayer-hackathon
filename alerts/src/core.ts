// Watches one vault and sends Telegram messages when something needs the owner or the guardian.
// Uses only fetch, so the same code runs in Node or in a Cloudflare Worker.
import { decodeAbiParameters, decodeEventLog, formatUnits, getAddress, parseAbiParameters } from "viem";
import { vaultAbi } from "./abi";

export interface Config {
  rpcUrl: string;
  vault: string;
  appUrl: string;       // link people open to act, for example https://latchkey.example/
  chainId: number;
  botToken: string;
  chatIds: string[];
  fetchImpl?: typeof fetch;
}

const NATIVE = "0x0000000000000000000000000000000000000000";
const SELECTORS = { symbol: "0x95d89b41", decimals: "0x313ce567" };

async function rpc(cfg: Config, method: string, params: unknown[]) {
  const f = cfg.fetchImpl ?? fetch;
  const r = await f(cfg.rpcUrl, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j: any = await r.json();
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result;
}

async function tokenMeta(cfg: Config, token: string, cache: Map<string, { symbol: string; decimals: number }>) {
  if (token.toLowerCase() === NATIVE) return { symbol: "OKB", decimals: 18 };
  const hit = cache.get(token.toLowerCase());
  if (hit) return hit;
  let meta = { symbol: "tokens", decimals: 18 };
  try {
    const s = await rpc(cfg, "eth_call", [{ to: token, data: SELECTORS.symbol }, "latest"]);
    const d = await rpc(cfg, "eth_call", [{ to: token, data: SELECTORS.decimals }, "latest"]);
    meta = { symbol: decodeAbiParameters(parseAbiParameters("string"), s)[0], decimals: Number(BigInt(d)) };
  } catch { /* keep the fallback */ }
  cache.set(token.toLowerCase(), meta);
  return meta;
}

export const amountText = (n: bigint, m: { symbol: string; decimals: number }) => {
  const v = Number(formatUnits(n, m.decimals));
  return `${v >= 1000 ? v.toLocaleString("en-US", { maximumFractionDigits: 2 }) : String(Number(v.toPrecision(6)))} ${m.symbol}`;
};

export function span(seconds: number) {
  if (seconds < 90) return `${seconds} seconds`;
  if (seconds < 5400) return `${Math.round(seconds / 60)} minutes`;
  if (seconds < 172800) return `${Math.round(seconds / 3600)} hours`;
  return `${Math.round(seconds / 86400)} days`;
}

/** Turns one decoded event into a plain message, or null if nobody needs to hear about it. */
export async function describe(
  cfg: Config, ev: { eventName: string; args: any }, blockTime: number,
  cache: Map<string, { symbol: string; decimals: number }>,
): Promise<string | null> {
  const a = ev.args;
  const link = `\nOpen: ${vaultLink(cfg)}`;
  switch (ev.eventName) {
    case "Queued": {
      const wait = span(Math.max(0, Number(a.eta) - blockTime));
      let what: string;
      if (Number(a.kind) === 0) what = `Send ${amountText(a.amount, await tokenMeta(cfg, a.token, cache))} to ${a.to}`;
      else if (Number(a.kind) === 1) what = `Let ${a.to} spend up to ${amountText(a.amount, await tokenMeta(cfg, a.token, cache))}`;
      else what = "Change a vault setting (for example the guardian or the cap)";
      return `ACTION WAITING in your vault.\n${what}\nQueued by ${a.by}. It runs in ${wait} unless someone cancels it.\nIf you did not do this, cancel it and freeze the vault.${link}`;
    }
    case "RecipientAdded":
      if (Number(a.activeAt) <= blockTime) return null; // saved at creation, usable at once
      return `New saved address waiting.\n${a.to}\nIt becomes usable in ${span(Number(a.activeAt) - blockTime)}. Remove it if you do not recognise it.${link}`;
    case "LookalikeHeld":
      return `LOOK-ALIKE ADDRESS. Waiting action ${a.id} sends to\n${a.to}\nwhich starts and ends like an address this vault knows:\n${a.twin}\nThe middle is different. This is how address poisoning works. It will NOT run until the guardian releases it. If nobody meant to pay this address, cancel it.${link}`;
    case "LookalikeSaved":
      return `A LOOK-ALIKE address was saved:\n${a.to}\nIt imitates ${a.twin}. Remove it unless you are sure.${link}`;
    case "Released": return `The guardian released waiting action ${a.id} after checking the address.`;
    case "AgentModeSet": return a.on
      ? `Agent mode is ON: the owner key is treated as an AI agent. Its app approvals always wait for you.${link}`
      : `Agent mode was turned OFF.${link}`;
    case "Frozen": return `The vault was FROZEN by ${a.by}. Nothing can move until both keys unfreeze.${link}`;
    case "UnfreezeRequested": return `${a.by} agreed to unfreeze the vault. It unfreezes when both keys agree.${link}`;
    case "Unfrozen": return `The vault is unfrozen.${link}`;
    case "Cancelled": return `A waiting action (number ${a.id}) was cancelled by ${a.by}.`;
    case "Executed": return `A waiting action (number ${a.id}) has run.`;
    case "ApprovalSet": return `An app approval was set: ${a.spender} can spend up to ${amountText(a.amount, await tokenMeta(cfg, a.token, cache))} until ${new Date(Number(a.expiry) * 1000).toUTCString()}.`;
    case "GuardianSet": return `The guardian key was changed to ${a.guardian}.${link}`;
    case "OwnerSet": return `The owner key was changed to ${a.owner}.${link}`;
    default: return null;
  }
}

/** A link that opens this vault in the app, on the overview, where the guardian sees "Was it you?" and Stop. */
export function vaultLink(cfg: Config) {
  const base = cfg.appUrl.replace(/\/?$/, "/");
  return `${base}?v=${cfg.vault}&n=${cfg.chainId}&tab=home`;
}

/** A one-tap button under alerts that need a decision. */
export function actionButton(cfg: Config, ev: { eventName: string; args: any }): { text: string; url: string } | undefined {
  if (ev.eventName === "Queued" || ev.eventName === "LookalikeHeld") return { text: "Open and stop it", url: vaultLink(cfg) };
  if (ev.eventName === "RecipientAdded" || ev.eventName === "LookalikeSaved") return { text: "Open and remove it", url: vaultLink(cfg) };
  return undefined;
}

export async function sendTelegram(cfg: Config, text: string, button?: { text: string; url: string }) {
  const f = cfg.fetchImpl ?? fetch;
  for (const chat_id of cfg.chatIds) {
    const r = await f(`https://api.telegram.org/bot${cfg.botToken}/sendMessage`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id, text, disable_web_page_preview: true,
        ...(button ? { reply_markup: { inline_keyboard: [[{ text: button.text, url: button.url }]] } } : {}) }),
    });
    if (!r.ok) throw new Error(`Telegram refused the message (${r.status})`);
  }
}

const LAST_EVENT_BLOCK = "0xcd3efe06"; // lastEventBlock(), version 2 vaults only
const getLogs = (cfg: Config, from: number, to: number): Promise<any[]> =>
  rpc(cfg, "eth_getLogs", [{ address: cfg.vault, fromBlock: "0x" + from.toString(16), toBlock: "0x" + to.toString(16) }]);

/** Version 2 vaults leave a trail: each block with events names the previous one. Walk it back to `after`. */
async function logsByTrail(cfg: Config, newest: number, after: number): Promise<any[]> {
  const out: any[][] = [];
  for (let b = newest, steps = 0; b > after && b !== 0 && steps < 500; steps++) {
    const logs = await getLogs(cfg, b, b);
    out.unshift(logs);
    let prev = 0;
    for (const l of logs) {
      try { const ev: any = decodeEventLog({ abi: vaultAbi, data: l.data, topics: l.topics }); if (ev.eventName === "Trail") prev = Number(ev.args.previousBlock); } catch { /* not ours */ }
    }
    b = prev;
  }
  return out.flat();
}

/** Reads new events since `lastBlock`, sends messages, returns the new last block. */
export async function poll(cfg: Config, lastBlock: number): Promise<{ lastBlock: number; sent: number }> {
  const latest = Number(BigInt(await rpc(cfg, "eth_blockNumber", [])));
  let sent = 0;
  const cache = new Map<string, { symbol: string; decimals: number }>();
  let logs: any[];
  const trailHead = await rpc(cfg, "eth_call", [{ to: cfg.vault, data: LAST_EVENT_BLOCK }, "latest"]).then((r: string) => (r && r.length > 2 ? Number(BigInt(r)) : null), () => null);
  if (trailHead !== null) {
    logs = trailHead > lastBlock ? await logsByTrail(cfg, trailHead, lastBlock) : [];
  } else {
    // version 1: the X Layer public RPCs refuse eth_getLogs over more than 100 blocks, so read in pieces
    logs = [];
    for (let from = lastBlock + 1; from <= latest; from += 100) logs.push(...await getLogs(cfg, from, Math.min(latest, from + 99)));
  }
  {
    for (const log of logs) {
      let ev;
      try { ev = decodeEventLog({ abi: vaultAbi, data: log.data, topics: log.topics }); } catch { continue; }
      const block = await rpc(cfg, "eth_getBlockByNumber", [log.blockNumber, false]);
      const text = await describe(cfg, ev as any, Number(BigInt(block.timestamp)), cache);
      if (text) { await sendTelegram(cfg, `Latchkey ${short(cfg.vault)}\n` + text, actionButton(cfg, ev as any)); sent++; }
    }
  }
  return { lastBlock: latest, sent };
}

const short = (a: string) => getAddress(a).slice(0, 6) + "…" + a.slice(-4);
