// Re-runs a vault's TapeOut policy circuit in the browser, gate by gate, so anyone can check the chain's answer.
//
// Netlist format (TAP-02): records with no header. A NAND record is 0x00 a:u24 b:u24, big-endian.
// Signal 0 is constant 0, signal 1 is constant 1, inputs are 2 .. 2+nIn-1 (bit i of the input bytes,
// least significant bit first), then one signal per gate. The outputs are the last nOut signals.
// This mirrors contracts/circuits/policy.js and contracts/contracts/NetlistProcessor.sol.
import { keccak256, toHex, type Address, type Hex, type PublicClient } from "viem";

export const processorAbi = [
  { type: "function", name: "eval", stateMutability: "view", inputs: [{ type: "uint256" }, { type: "bytes" }], outputs: [{ type: "bytes" }] },
  { type: "function", name: "circuitInfo", stateMutability: "view", inputs: [{ type: "uint256" }], outputs: [{ type: "uint32" }, { type: "uint32" }, { type: "uint32" }, { type: "uint32" }] },
  { type: "function", name: "netlist", stateMutability: "view", inputs: [{ type: "uint256" }], outputs: [{ type: "bytes" }] },
] as const;

/** The eight facts the vault packs into one byte, in bit order (bit 0 first). */
export const INPUTS = ["BIG", "FIRST", "TWIN", "HEAVY", "FRESH", "APPROVE", "AGENT", "INCIDENT"] as const;
export type Fact = (typeof INPUTS)[number];

/** Plain words for each fact: a short label for the diagram, and a sentence for when it is on or off. */
export const FACTS: Record<Fact, { short: string; on: string; off: string }> = {
  BIG: { short: "Big", on: "More than half of what the vault holds", off: "Half the vault or less" },
  FIRST: { short: "First", on: "Never paid this address before", off: "Paid this address before" },
  TWIN: { short: "Look-alike", on: "Looks like an address you know, but is not it", off: "Not a look-alike" },
  HEAVY: { short: "Heavy", on: "Uses more than half of today's limit", off: "Half of today's limit or less" },
  FRESH: { short: "New", on: "Saved less than 7 days ago, or not saved", off: "Saved more than 7 days ago" },
  APPROVE: { short: "Approval", on: "Lets an app spend, not a payment", off: "A payment" },
  AGENT: { short: "Agent", on: "The owner key is an AI agent", off: "A person holds the owner key" },
  INCIDENT: { short: "Unfrozen", on: "The vault was unfrozen in the last day", off: "No unfreeze in the last day" },
};

export interface Preset { key: string; name: string; blocks: { when: Fact[]; why: string }[] }

/** The same plain rules as contracts/circuits/policy.js. The fast lane closes if any line is fully true. */
export const PRESETS: Preset[] = [
  {
    key: "standard", name: "Latchkey Standard",
    blocks: [
      { when: ["TWIN"], why: "The address looks like one you know, but is not it" },
      { when: ["BIG", "FIRST"], why: "More than half the vault, to an address never paid before" },
      { when: ["FRESH", "HEAVY"], why: "A newly saved address and more than half of today's limit" },
      { when: ["INCIDENT"], why: "The vault was unfrozen less than a day ago" },
      { when: ["AGENT", "FIRST"], why: "An AI agent paying an address for the first time" },
      { when: ["AGENT", "APPROVE"], why: "An AI agent giving an app permission to spend" },
    ],
  },
  {
    key: "strict", name: "Latchkey Strict",
    blocks: [
      { when: ["TWIN"], why: "The address looks like one you know, but is not it" },
      { when: ["FIRST"], why: "An address never paid before" },
      { when: ["BIG"], why: "More than half the vault" },
      { when: ["HEAVY"], why: "More than half of today's limit" },
      { when: ["INCIDENT"], why: "The vault was unfrozen less than a day ago" },
      { when: ["APPROVE"], why: "Giving an app permission to spend" },
    ],
  },
];

export type Gate = [number, number];

/** Compiles plain rules to a NAND netlist, exactly as policy.js does, so a known circuit can be recognised. */
export function compile(p: Preset): { netlist: Hex; gates: Gate[] } {
  const nIn = INPUTS.length;
  const gates: Gate[] = [];
  const sig = (f: Fact) => 2 + INPUTS.indexOf(f);
  const nand = (a: number, b: number) => { gates.push([a, b]); return 2 + nIn + gates.length - 1; };
  const not = (a: number) => nand(a, a);
  const and = (a: number, b: number) => not(nand(a, b));
  const or = (a: number, b: number) => nand(not(a), not(b));
  let blocked: number | null = null;
  for (const rule of p.blocks) {
    let term = sig(rule.when[0]);
    for (const f of rule.when.slice(1)) term = and(term, sig(f));
    blocked = blocked === null ? term : or(blocked, term);
  }
  not(blocked!);
  return { netlist: encode(gates), gates };
}

export function encode(gates: Gate[]): Hex {
  const u24 = (n: number) => n.toString(16).padStart(6, "0");
  return ("0x" + gates.map(([a, b]) => "00" + u24(a) + u24(b)).join("")) as Hex;
}

/** Reads the NAND records. Throws on anything this evaluator does not know, or a gate that reads ahead. */
export function decode(netlist: Hex, nIn: number): Gate[] {
  const h = netlist.slice(2);
  if (h.length % 14 !== 0) throw new Error("The netlist is not a whole number of gates.");
  const gates: Gate[] = [];
  for (let p = 0; p < h.length; p += 14) {
    if (h.slice(p, p + 2) !== "00") throw new Error("This circuit uses a gate other than NAND. The browser check only knows NAND.");
    const a = parseInt(h.slice(p + 2, p + 8), 16), b = parseInt(h.slice(p + 8, p + 14), 16);
    const limit = 2 + nIn + gates.length;
    if (a >= limit || b >= limit) throw new Error("A gate reads a signal that does not exist yet.");
    gates.push([a, b]);
  }
  return gates;
}

/** Runs the circuit on one input byte. `signals` keeps every value: constants, inputs, then each gate. */
export function evaluate(gates: Gate[], nIn: number, nOut: number, input: number): { signals: number[]; outputs: number[] } {
  const s = [0, 1];
  for (let i = 0; i < nIn; i++) s.push(i < 8 ? (input >> i) & 1 : 0);
  for (const [a, b] of gates) s.push(1 - (s[a] & s[b]));
  return { signals: s, outputs: s.slice(s.length - nOut) };
}

/** What the written rules say, without the circuit. */
export function intended(p: Preset, input: number): number {
  const has = (f: Fact) => ((input >> INPUTS.indexOf(f)) & 1) === 1;
  return p.blocks.some((r) => r.when.every(has)) ? 0 : 1;
}

/** The preset whose compiled netlist is exactly this one, if any. */
export function knownPreset(netlist: Hex): Preset | undefined {
  const n = netlist.toLowerCase();
  return PRESETS.find((p) => compile(p).netlist === n);
}

/** The rules that are fully true for this input: why the circuit closes the fast lane. */
export function firedRules(p: Preset, input: number) {
  const has = (f: Fact) => ((input >> INPUTS.indexOf(f)) & 1) === 1;
  return p.blocks.filter((r) => r.when.every(has));
}

export interface Circuit { netlist: Hex; hash: Hex; nIn: number; nOut: number; nState: number; gateCount: number; gates: Gate[] }

/** Fetches a circuit from a TapeOut processor and decodes it. */
export async function readCircuit(client: PublicClient, processor: Address, id: bigint): Promise<Circuit> {
  const [info, netlist] = await Promise.all([
    client.readContract({ address: processor, abi: processorAbi, functionName: "circuitInfo", args: [id] }),
    client.readContract({ address: processor, abi: processorAbi, functionName: "netlist", args: [id] }),
  ]);
  const [nIn, nOut, nState, gateCount] = info.map(Number);
  const gates = decode(netlist, nIn);
  return { netlist, hash: keccak256(netlist), nIn, nOut, nState, gateCount, gates };
}

/** The chain's own answer: the processor evaluates the same byte. Returns the first output bit. */
export async function chainEval(client: PublicClient, processor: Address, id: bigint, input: number): Promise<number> {
  const out = await client.readContract({ address: processor, abi: processorAbi, functionName: "eval", args: [id, toHex(input, { size: 1 })] });
  return out.length > 2 ? parseInt(out.slice(2, 4), 16) & 1 : 0;
}

/** The chain's answer, tagged with the input byte it was asked about. */
export type ChainAnswer = { input: number; out: number | "error" } | null;

/** What to show next to the browser's answer. The chain side counts only when it answered the byte on screen now:
 *  after a fact is switched, the chain's previous answer belongs to the old byte and must not be compared. */
export function compareAnswers(browser: number | null, chain: ChainAnswer, input: number | null): { chain: number | "error" | "asking"; match: boolean | null } {
  if (input === null || !chain || chain.input !== input) return { chain: "asking", match: null };
  if (chain.out === "error") return { chain: "error", match: null };
  return { chain: chain.out, match: browser === null ? null : browser === chain.out };
}

/** Depth of each gate (inputs are depth 0), for laying the diagram out left to right. */
export function depths(gates: Gate[], nIn: number): number[] {
  const d = new Array(2 + nIn).fill(0);
  for (const [a, b] of gates) d.push(1 + Math.max(d[a], d[b]));
  return d;
}
