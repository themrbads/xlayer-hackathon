// The tools an AI agent gets for a Latchkey vault. The agent holds the OWNER key, so it can ask the vault
// to pay, but the vault decides what goes now and what waits for the human guardian. Nothing here tries
// to get around the wait: there is no tool to freeze, unfreeze, release, change limits or turn agent mode off.
import {
  BaseError, ContractFunctionRevertedError, decodeEventLog, formatUnits, getAddress, isAddress,
  keccak256, parseAbi, parseUnits, toHex, zeroAddress, type Address,
} from "viem";
import { z } from "zod";
import { vaultAbi } from "./abi.js";
import type { Ctx } from "./config.js";

export const NATIVE = zeroAddress;
const GRACE = 7 * 24 * 3600;
const erc20 = parseAbi([
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function balanceOf(address) view returns (uint256)",
]);
const processorAbi = parseAbi([
  "function eval(uint256 id, bytes inputs) view returns (bytes)",
  "function netlist(uint256 id) view returns (bytes)",
]);

/** Plain words for each fact the vault gives the policy circuit (see BIT_* in Latchkey.sol). */
export const POLICY_FACTS = [
  "the amount is more than half of what the vault holds",
  "this address has never been paid before",
  "the address looks like a known one but is not it",
  "after this, more than half of today's limit would be used",
  "the address was saved less than 7 days ago",
  "this is an app approval, not a payment",
  "the owner key is an AI agent (agent mode)",
  "the vault was unfrozen less than a day ago",
];

export interface ToolResult { ok: boolean; text: string; data: Record<string, unknown> }

// ------------------------------------------------------------------ helpers
const read = (ctx: Ctx, functionName: string, args: unknown[] = []): Promise<any> =>
  (ctx.pub as any).readContract({ address: ctx.vault, abi: vaultAbi, functionName, args });

interface TokenMeta { address: Address; symbol: string; decimals: number }

export async function tokenMeta(ctx: Ctx, token?: string): Promise<TokenMeta> {
  const t = (token ?? "").trim();
  if (!t || /^(okb|native)$/i.test(t) || t.toLowerCase() === NATIVE) return { address: NATIVE, symbol: "OKB", decimals: 18 };
  if (!isAddress(t)) throw new UserError(`"${t}" is not a token. Use "OKB" for the native coin or a token's 0x address.`);
  const address = getAddress(t);
  let symbol = "tokens", decimals = 18;
  try { symbol = await ctx.pub.readContract({ address, abi: erc20, functionName: "symbol" }); } catch { /* keep fallback */ }
  try { decimals = Number(await ctx.pub.readContract({ address, abi: erc20, functionName: "decimals" })); } catch { /* keep fallback */ }
  return { address, symbol, decimals };
}

async function balanceOf(ctx: Ctx, t: TokenMeta): Promise<bigint> {
  if (t.address === NATIVE) return ctx.pub.getBalance({ address: ctx.vault });
  try { return await ctx.pub.readContract({ address: t.address, abi: erc20, functionName: "balanceOf", args: [ctx.vault] }); }
  catch { return 0n; }
}

const fmt = (n: bigint, t: TokenMeta) => `${formatUnits(n, t.decimals)} ${t.symbol}`;

function name(ctx: Ctx, a: string) {
  if (a === NATIVE) return "nobody";
  const l = ctx.labels.get(a.toLowerCase());
  return l ? `${l} (${getAddress(a)})` : getAddress(a);
}

export function span(seconds: number) {
  if (seconds <= 0) return "now";
  if (seconds < 90) return `${seconds} seconds`;
  if (seconds < 5400) return `${Math.round(seconds / 60)} minutes`;
  if (seconds < 172800) return `${Math.round(seconds / 3600)} hours`;
  return `${Math.round(seconds / 86400)} days`;
}

const iso = (t: number) => new Date(t * 1000).toISOString().replace(".000Z", "Z");

async function chainNow(ctx: Ctx) {
  return Number((await ctx.pub.getBlock({ blockTag: "latest" })).timestamp);
}

function parseAddress(a: string, what = "address"): Address {
  if (!isAddress(a, { strict: false })) throw new UserError(`"${a}" is not a valid ${what}.`);
  return getAddress(a);
}

function parseAmount(amount: string, t: TokenMeta): bigint {
  let n: bigint;
  try { n = parseUnits(String(amount).trim(), t.decimals); } catch { throw new UserError(`"${amount}" is not an amount. Write it like "0.5".`); }
  if (n <= 0n) throw new UserError("The amount must be more than zero.");
  return n;
}

/** An error whose message is safe and useful to show the agent as is. */
export class UserError extends Error {}

const REVERTS: Record<string, string> = {
  NotOwner: "This key is not the vault's owner key, so the vault refused.",
  IsFrozen: "The vault is frozen. Nothing can be sent or run until both keys unfreeze it. Only the human can do that.",
  BadParams: "The vault refused the request: one of the values is not allowed.",
  AlreadySaved: "That address is already saved.",
  TooMany: "The saved list is full (32 addresses).",
  NoSuchAction: "There is no waiting action with that number.",
  NotPending: "That action is no longer waiting (it already ran or was cancelled).",
  Held: "That action is HELD as a look-alike. Only the human guardian can release it.",
  TooEarly: "That action's waiting time is not over yet.",
  Expired: "That action expired (it was not run within 7 days of its time).",
  TransferFailed: "The transfer failed. The vault may not hold enough of that token.",
  Reentrant: "The vault refused a nested call.",
};

export function explainError(e: unknown): string {
  if (e instanceof UserError) return e.message;
  if (e instanceof BaseError) {
    const r = e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
    const n = r?.data?.errorName;
    if (n && REVERTS[n]) return REVERTS[n];
    if (n) return `The vault refused: ${n}.`;
    if (/insufficient funds/i.test(e.message)) return "The agent's key has no gas money (OKB) to pay for the transaction.";
    return `The vault or the network refused: ${e.shortMessage}`;
  }
  return `Something went wrong: ${e instanceof Error ? e.message : String(e)}`;
}

// ----------------------------------------------------------- the fast lane
export type Verdict = "fast" | "wait" | "held" | "frozen";

export interface Prediction {
  verdict: Verdict;
  reasons: string[];
  saved: boolean; active: boolean; activeAt: number; paidBefore: boolean;
  twin: Address | null; remainingToday: bigint; policy: null | { bits: number; facts: string[]; allows: boolean; note?: string };
}

/** Works out, as the vault would, whether a send goes now or waits. The vault's own check in `send` is what counts. */
export async function predict(ctx: Ctx, t: TokenMeta, to: Address, amount: bigint): Promise<Prediction> {
  const [frozen, activeAt, active, paid, twin, remaining, cap, proc] = await Promise.all([
    read(ctx, "frozen"), read(ctx, "recipientActiveAt", [to]), read(ctx, "isActiveRecipient", [to]),
    read(ctx, "paidBefore", [to]), read(ctx, "twinOf", [to]), read(ctx, "remainingToday", [t.address]),
    read(ctx, "dailyCap", [t.address]), read(ctx, "policyProcessor"),
  ]);
  const reasons: string[] = [];
  const twinAddr = twin === NATIVE ? null : (twin as Address);
  const now = await chainNow(ctx);
  if (Number(activeAt) === 0) reasons.push("it is not a saved address");
  else if (!active) reasons.push(`it is saved but only becomes usable in ${span(Number(activeAt) - now)} (${iso(Number(activeAt))})`);
  if (cap === 0n) reasons.push(`the vault has no daily limit for ${t.symbol}, so every ${t.symbol} send waits`);
  else if (amount > remaining) reasons.push(`it is more than today's limit left (${fmt(remaining, t)})`);
  if (twinAddr) reasons.push(`it LOOKS LIKE ${name(ctx, twinAddr)} (same first and last 4 characters, different middle): this is how address poisoning works`);

  let policy: Prediction["policy"] = null;
  if (proc !== NATIVE) {
    const [bits, circuit, hash] = await Promise.all([
      read(ctx, "policyInputs", [t.address, to, amount, false]), read(ctx, "policyCircuit"), read(ctx, "policyNetlistHash"),
    ]);
    const facts = POLICY_FACTS.filter((_, i) => (Number(bits) >> i) & 1);
    let allows = false, note: string | undefined;
    try {
      const nl = await ctx.pub.readContract({ address: proc, abi: processorAbi, functionName: "netlist", args: [circuit] });
      if (keccak256(nl) !== hash) note = "the policy circuit changed since it was set, so the vault treats it as a no";
      else {
        const out = await ctx.pub.readContract({ address: proc, abi: processorAbi, functionName: "eval", args: [circuit, toHex(Number(bits), { size: 1 })] });
        allows = out.length > 2 && (parseInt(out.slice(2, 4), 16) & 1) === 1;
      }
    } catch { note = "the policy circuit could not be run, so the vault treats it as a no"; }
    policy = { bits: Number(bits), facts, allows, note };
    if (!allows) reasons.push(`the vault's policy circuit says wait${note ? ` (${note})` : facts.length ? ` (facts: ${facts.join("; ")})` : ""}`);
  }
  const verdict: Verdict = frozen ? "frozen" : twinAddr ? "held" : reasons.length ? "wait" : "fast";
  if (frozen) reasons.unshift("the vault is frozen");
  return { verdict, reasons, saved: Number(activeAt) !== 0, active, activeAt: Number(activeAt), paidBefore: paid, twin: twinAddr, remainingToday: remaining, policy };
}

// -------------------------------------------------------------- the tools
interface ActionView {
  id: number; kind: "payment" | "app approval" | "settings change"; to: Address; token: Address; amount: string;
  eta: number; held: boolean; ready: boolean; twin: Address | null; summary: string;
}

async function waiting(ctx: Ctx): Promise<ActionView[]> {
  const [ids, list] = (await read(ctx, "getActions", [0n, 50n])) as [bigint[], any[]];
  const now = await chainNow(ctx);
  const out: ActionView[] = [];
  for (let i = 0; i < ids.length; i++) {
    const a = list[i];
    if (a.done || a.cancelled || now > Number(a.eta) + GRACE) continue;
    const kind = (["payment", "app approval", "settings change"] as const)[Number(a.kind)];
    const t = await tokenMeta(ctx, a.token);
    const twin = a.held ? ((await read(ctx, "twinOf", [a.to])) as Address) : NATIVE;
    const ready = !a.held && now >= Number(a.eta);
    const what = kind === "payment" ? `pay ${fmt(a.amount, t)} to ${name(ctx, a.to)}`
      : kind === "app approval" ? `let ${name(ctx, a.to)} spend up to ${fmt(a.amount, t)}` : "change a vault setting";
    const state = a.held ? `HELD as a look-alike${twin !== NATIVE ? ` of ${name(ctx, twin)}` : ""}: only the human guardian can release it`
      : ready ? "ready to run now" : `Can run in ${span(Number(a.eta) - now)} (${iso(Number(a.eta))}) unless the guardian cancels it`;
    out.push({ id: Number(ids[i]), kind, to: a.to, token: a.token, amount: formatUnits(a.amount, t.decimals), eta: Number(a.eta),
      held: a.held, ready, twin: twin === NATIVE ? null : twin, summary: `#${ids[i]}: ${what}. ${state}.` });
  }
  return out;
}

export async function vaultStatus(ctx: Ctx): Promise<ToolResult> {
  const [owner, guardian, agentMode, frozen, delay, tokens, saved, proc] = await Promise.all([
    read(ctx, "owner"), read(ctx, "guardian"), read(ctx, "ownerIsAgent"), read(ctx, "frozen"), read(ctx, "delay"),
    read(ctx, "tokenList"), read(ctx, "savedList"), read(ctx, "policyProcessor"),
  ]);
  const now = await chainNow(ctx);
  const tokenAddrs: string[] = [NATIVE, ...(tokens as string[]).filter((t) => t !== NATIVE)];
  const balances = [];
  for (const a of tokenAddrs) {
    const t = await tokenMeta(ctx, a);
    const [bal, left, cap] = await Promise.all([balanceOf(ctx, t), read(ctx, "remainingToday", [t.address]), read(ctx, "dailyCap", [t.address])]);
    balances.push({ token: t.address, symbol: t.symbol, balance: formatUnits(bal, t.decimals), dailyLimit: formatUnits(cap, t.decimals), leftToday: formatUnits(left, t.decimals) });
  }
  const [addrs, at] = saved as [Address[], bigint[]];
  const savedView = addrs.map((a, i) => ({ address: a, label: ctx.labels.get(a.toLowerCase()) ?? null, active: now >= Number(at[i]), activeAt: Number(at[i]) }));
  const w = await waiting(ctx);
  const lines = [
    `Vault ${ctx.vault} on ${ctx.chain.name}.`,
    frozen ? "FROZEN: nothing can move until both keys unfreeze it." : "Not frozen.",
    agentMode ? "Agent mode is ON: you (the AI agent) hold the owner key and a human holds the guardian key." : "Agent mode is off.",
    owner.toLowerCase() === ctx.account.address.toLowerCase() ? "Your key is the owner key." : `WARNING: your key (${ctx.account.address}) is not this vault's owner (${owner}). Sends will be refused.`,
    `Guardian (human): ${guardian}. Waiting time for anything unusual: ${span(Number(delay))}.`,
    ...balances.map((b) => `${b.symbol}: ${b.balance} held. Daily limit for fast sends ${b.dailyLimit}, ${b.leftToday} left today.`),
    `Saved addresses (${savedView.length}): ${savedView.map((s) => `${s.label ? `${s.label} ` : ""}${s.address}${s.active ? "" : ` (usable in ${span(s.activeAt - now)})`}`).join("; ") || "none"}.`,
    proc !== NATIVE ? `A policy circuit at ${proc} can make fast sends wait.` : "No policy circuit.",
    w.length ? `Waiting actions (${w.length}):\n${w.map((x) => "  " + x.summary).join("\n")}` : "No waiting actions.",
  ];
  return { ok: true, text: lines.join("\n"), data: {
    vault: ctx.vault, chainId: ctx.chain.id, agent: ctx.account.address, owner, guardian, agentMode, frozen, delaySeconds: Number(delay),
    balances, saved: savedView, policyProcessor: proc === NATIVE ? null : proc, waiting: w,
  } };
}

export async function checkAddress(ctx: Ctx, args: { address: string; amount?: string; token?: string }): Promise<ToolResult> {
  const to = parseAddress(args.address);
  const t = await tokenMeta(ctx, args.token);
  const amount = args.amount ? parseAmount(args.amount, t) : 10n ** BigInt(Math.max(0, t.decimals - 6)); // a tiny amount if none given
  const p = await predict(ctx, t, to, amount);
  const what = args.amount ? `A send of ${fmt(amount, t)}` : "A small send";
  const verdictText = {
    fast: `${what} to this address would go NOW (saved, usable, within today's limit, not a look-alike${p.policy ? ", policy circuit agrees" : ""}).`,
    wait: `${what} to this address would WAIT in the queue, because ${p.reasons.join("; and ")}. The human guardian can cancel it while it waits.`,
    held: `${what} to this address would be HELD, because ${p.reasons.join("; and ")}. It will not run until the human guardian releases it.`,
    frozen: "The vault is frozen: no send can be made right now.",
  }[p.verdict];
  const facts = [
    `${name(ctx, to)}:`,
    p.saved ? (p.active ? "saved and usable." : `saved, usable from ${iso(p.activeAt)}.`) : "not saved.",
    p.paidBefore ? "Paid before." : "Never paid before.",
    p.twin ? `LOOK-ALIKE of ${name(ctx, p.twin)}.` : "Not a look-alike of any address this vault knows.",
  ];
  return { ok: true, text: `${facts.join(" ")}\n${verdictText}`, data: {
    address: to, token: t.address, amount: formatUnits(amount, t.decimals), verdict: p.verdict, reasons: p.reasons,
    saved: p.saved, active: p.active, activeAt: p.activeAt, paidBefore: p.paidBefore, lookalikeOf: p.twin,
    leftToday: formatUnits(p.remainingToday, t.decimals), policy: p.policy,
  } };
}

export async function send(ctx: Ctx, args: { token?: string; to: string; amount: string }): Promise<ToolResult> {
  const to = parseAddress(args.to, "recipient address");
  const t = await tokenMeta(ctx, args.token);
  const amount = parseAmount(args.amount, t);
  const p = await predict(ctx, t, to, amount);
  const { request } = await ctx.pub.simulateContract({ address: ctx.vault, abi: vaultAbi, functionName: "send", args: [t.address, to, amount], account: ctx.account });
  const hash = await ctx.wallet.writeContract(request as any);
  const rc = await ctx.pub.waitForTransactionReceipt({ hash });
  if (rc.status !== "success") throw new UserError("The transaction failed on chain.");
  let sent = false, id = 0, eta = 0; let twin: Address | null = null;
  for (const l of rc.logs) {
    if (l.address.toLowerCase() !== ctx.vault.toLowerCase()) continue;
    try {
      const ev: any = decodeEventLog({ abi: vaultAbi, data: l.data, topics: l.topics });
      if (ev.eventName === "Sent") sent = true;
      if (ev.eventName === "Queued") { id = Number(ev.args.id); eta = Number(ev.args.eta); }
      if (ev.eventName === "LookalikeHeld") twin = ev.args.twin;
    } catch { /* not ours */ }
  }
  const now = await chainNow(ctx);
  const outcome = sent ? "sent" : twin ? "held" : "queued";
  const why = p.reasons.length ? ` Why: ${p.reasons.join("; ")}.` : "";
  const text = outcome === "sent"
    ? `SENT: ${fmt(amount, t)} went to ${name(ctx, to)} just now (transaction ${hash}).`
    : outcome === "held"
      ? `HELD (action #${id}): ${fmt(amount, t)} to ${name(ctx, to)} did NOT go. This address looks like ${name(ctx, twin!)} but is not it.` +
        ` It will not run until the human guardian checks it and releases it, and the guardian can cancel it. Do not try to send it another way; tell the human.`
      : `WAITING (action #${id}): ${fmt(amount, t)} to ${name(ctx, to)} did NOT go yet. It can run in ${span(eta - now)} (${iso(eta)}) with run_ready, unless the human guardian cancels it first.${why}`;
  return { ok: true, text, data: { outcome, actionId: id || null, canRunAt: eta || null, token: t.address, to, amount: formatUnits(amount, t.decimals), tx: hash, lookalikeOf: twin, reasons: p.reasons } };
}

export async function proposeNewRecipient(ctx: Ctx, args: { address: string; label?: string }): Promise<ToolResult> {
  const to = parseAddress(args.address);
  const { request } = await ctx.pub.simulateContract({ address: ctx.vault, abi: vaultAbi, functionName: "addRecipient", args: [to], account: ctx.account });
  const hash = await ctx.wallet.writeContract(request as any);
  const rc = await ctx.pub.waitForTransactionReceipt({ hash });
  if (rc.status !== "success") throw new UserError("The transaction failed on chain.");
  let activeAt = 0; let twin: Address | null = null;
  for (const l of rc.logs) {
    try {
      const ev: any = decodeEventLog({ abi: vaultAbi, data: l.data, topics: l.topics });
      if (ev.eventName === "RecipientAdded") activeAt = Number(ev.args.activeAt);
      if (ev.eventName === "LookalikeSaved") twin = ev.args.twin;
    } catch { /* not ours */ }
  }
  const label = args.label?.trim().slice(0, 60);
  if (label) ctx.labels.set(to.toLowerCase(), label);
  const now = await chainNow(ctx);
  let text = `Proposed ${name(ctx, to)} as a saved address. It becomes usable in ${span(activeAt - now)} (${iso(activeAt)}). Until then, sends to it wait in the queue. The human guardian is told and can remove it.`;
  if (twin) text += ` WARNING: it LOOKS LIKE ${name(ctx, twin)}. Sends to it will always be held for the guardian.`;
  return { ok: true, text, data: { address: to, label: label ?? null, activeAt, lookalikeOf: twin, tx: hash } };
}

export async function listWaiting(ctx: Ctx): Promise<ToolResult> {
  const w = await waiting(ctx);
  return { ok: true, text: w.length ? w.map((x) => x.summary).join("\n") : "Nothing is waiting.", data: { waiting: w } };
}

export async function runReady(ctx: Ctx, args: { id: number }): Promise<ToolResult> {
  const id = BigInt(args.id);
  const a: any = await read(ctx, "getAction", [id]);
  const now = await chainNow(ctx);
  if (Number(a.eta) === 0) throw new UserError(REVERTS.NoSuchAction);
  if (a.done || a.cancelled) throw new UserError(a.cancelled ? "That action was cancelled (by the guardian or the owner). It will not run." : "That action already ran.");
  if (a.held) throw new UserError(REVERTS.Held);
  if (now < Number(a.eta)) throw new UserError(`Not yet: action #${id} can run in ${span(Number(a.eta) - now)} (${iso(Number(a.eta))}).`);
  const { request } = await ctx.pub.simulateContract({ address: ctx.vault, abi: vaultAbi, functionName: "execute", args: [id], account: ctx.account });
  const hash = await ctx.wallet.writeContract(request as any);
  const rc = await ctx.pub.waitForTransactionReceipt({ hash });
  if (rc.status !== "success") throw new UserError("The transaction failed on chain.");
  const t = await tokenMeta(ctx, a.token);
  const what = Number(a.kind) === 0 ? `${fmt(a.amount, t)} went to ${name(ctx, a.to)}` : Number(a.kind) === 1 ? `the app approval for ${name(ctx, a.to)} is set` : "the settings change is done";
  return { ok: true, text: `Ran action #${id}: ${what} (transaction ${hash}).`, data: { id: Number(id), tx: hash } };
}

// -------------------------------------------------------- tool definitions
const addr = z.string().describe("A 0x address (42 characters).");
const tokenArg = z.string().optional().describe('"OKB" for the native coin (default), or a token\'s 0x address.');

export const TOOLS = {
  vault_status: {
    description: "Show the Latchkey vault: balances, today's limit left for fast sends, saved addresses, whether agent mode is on or the vault is frozen, and every action waiting for the human guardian (look-alikes are flagged HELD).",
    schema: z.object({}),
    run: (ctx: Ctx) => vaultStatus(ctx),
  },
  check_address: {
    description: "Check an address before paying it: is it saved and usable, has it been paid before, does it look like another address this vault knows (a look-alike, the shape of address poisoning), and would a send of this amount go now or wait, and why. Read-only.",
    schema: z.object({ address: addr, amount: z.string().optional().describe('Amount in whole units, like "0.5". Optional.'), token: tokenArg }),
    run: (ctx: Ctx, a: any) => checkAddress(ctx, a),
  },
  send: {
    description: "Ask the vault to pay someone. The vault decides: a payment to a saved, usable address within today's limit goes now. Anything else waits in a delay queue that the human guardian can cancel, and a payment to a look-alike address is HELD until the guardian releases it. You cannot skip the wait. The result says SENT, WAITING or HELD.",
    schema: z.object({ to: addr, amount: z.string().describe('Amount in whole units, like "0.5" (not wei).'), token: tokenArg }),
    run: (ctx: Ctx, a: any) => send(ctx, a),
  },
  propose_new_recipient: {
    description: "Propose a new address to save, for example a new supplier. It only becomes usable after the vault's waiting time, the human guardian is told, and the guardian can remove it. Payments to it wait until then.",
    schema: z.object({ address: addr, label: z.string().optional().describe("A short name, like the supplier's name. Kept by this tool only, not on chain.") }),
    run: (ctx: Ctx, a: any) => proposeNewRecipient(ctx, a),
  },
  list_waiting: {
    description: "List the actions waiting in the vault's queue: what each one does, when it can run, and whether it is HELD as a look-alike.",
    schema: z.object({}),
    run: (ctx: Ctx) => listWaiting(ctx),
  },
  run_ready: {
    description: "Run one waiting action whose waiting time is over. It refuses if the time is not up, if the guardian cancelled it, or if it is HELD as a look-alike (only the human guardian can release those).",
    schema: z.object({ id: z.coerce.number().int().positive().describe("The action number, from send or list_waiting.") }),
    run: (ctx: Ctx, a: any) => runReady(ctx, a),
  },
} as const;

export type ToolName = keyof typeof TOOLS;

/** Runs one tool by name with untrusted arguments. Never throws; the text is scrubbed of the key. */
export async function callTool(ctx: Ctx, toolName: string, rawArgs: unknown): Promise<ToolResult> {
  const tool = (TOOLS as Record<string, (typeof TOOLS)[ToolName]>)[toolName];
  let res: ToolResult;
  if (!tool) res = { ok: false, text: `There is no tool called "${toolName}".`, data: {} };
  else {
    const parsed = tool.schema.safeParse(rawArgs ?? {});
    if (!parsed.success) res = { ok: false, text: `Bad arguments: ${parsed.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ")}`, data: {} };
    else {
      try { res = await tool.run(ctx, parsed.data as any); }
      catch (e) { res = { ok: false, text: explainError(e), data: {} }; }
    }
  }
  const data = JSON.parse(ctx.scrub(JSON.stringify(res.data, (_, v) => (typeof v === "bigint" ? v.toString() : v))));
  return { ok: res.ok, text: ctx.scrub(res.text), data };
}

/** The same tools in the OpenAI / OpenRouter function-calling format. */
export function openAiTools() {
  return Object.entries(TOOLS).map(([n, t]) => {
    const { $schema, ...parameters } = z.toJSONSchema(t.schema) as any;
    return { type: "function" as const, function: { name: n, description: t.description, parameters } };
  });
}
