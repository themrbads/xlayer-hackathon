// The Latchkey policy circuits, written as plain rules and compiled to a TapeOut netlist (TAP-02).
//
// A policy circuit gets one byte of facts about a send (see the BIT_* constants in Latchkey.sol) and
// returns one bit: 1 lets the send use the fast lane, 0 sends it to the delay queue. The vault asks the
// circuit only after its own checks pass, so a circuit can only make the vault stricter.
//
// Netlist format (TAP-02 §2): records with no header. NAND is 0x00 a:u24 b:u24, big-endian.
// Signal 0 is constant 0, signal 1 is constant 1, inputs are 2 .. 2+nIn-1, then one signal per gate.
// The outputs are the last nOut signals.

const INPUTS = ["BIG", "FIRST", "TWIN", "HEAVY", "FRESH", "APPROVE", "AGENT", "INCIDENT"];

/** Builds a NAND-only circuit. Each helper returns a signal index. */
function builder(nIn) {
  const gates = [];
  const sig = (name) => 2 + INPUTS.indexOf(name);
  const nand = (a, b) => { gates.push([a, b]); return 2 + nIn + gates.length - 1; };
  const not = (a) => nand(a, a);
  const and = (a, b) => not(nand(a, b));
  const or = (a, b) => nand(not(a), not(b));
  return { gates, sig, nand, not, and, or };
}

/**
 * The fast lane is closed if ANY of these is true. Each entry is a list of facts that must all be true.
 * Written for people first: the app shows these sentences next to the circuit.
 */
const PRESETS = {
  standard: {
    name: "Latchkey Standard",
    blocks: [
      { when: ["TWIN"], why: "The address looks like one you know, but is not it" },
      { when: ["BIG", "FIRST"], why: "More than half the vault, to an address never paid before" },
      { when: ["FRESH", "HEAVY"], why: "A newly saved address and more than half of today's limit" },
      { when: ["INCIDENT"], why: "The vault was unfrozen less than a day ago" },
      { when: ["AGENT", "FIRST"], why: "An AI agent paying an address for the first time" },
      { when: ["AGENT", "APPROVE"], why: "An AI agent giving an app permission to spend" },
    ],
  },
  strict: {
    name: "Latchkey Strict",
    blocks: [
      { when: ["TWIN"], why: "The address looks like one you know, but is not it" },
      { when: ["FIRST"], why: "An address never paid before" },
      { when: ["BIG"], why: "More than half the vault" },
      { when: ["HEAVY"], why: "More than half of today's limit" },
      { when: ["INCIDENT"], why: "The vault was unfrozen less than a day ago" },
      { when: ["APPROVE"], why: "Giving an app permission to spend" },
    ],
  },
};

/** Compiles a preset to { netlist: Buffer, nIn, nOut, gates }. */
function compile(preset) {
  const nIn = INPUTS.length;
  const b = builder(nIn);
  // blocked = OR over rules of (AND over the rule's facts); allow = NOT blocked
  let blocked = null;
  for (const rule of preset.blocks) {
    let term = b.sig(rule.when[0]);
    for (const f of rule.when.slice(1)) term = b.and(term, b.sig(f));
    blocked = blocked === null ? term : b.or(blocked, term);
  }
  b.not(blocked); // the last signal is the output
  const netlist = Buffer.alloc(b.gates.length * 7);
  b.gates.forEach(([x, y], i) => {
    netlist[i * 7] = 0x00;
    netlist.writeUIntBE(x, i * 7 + 1, 3);
    netlist.writeUIntBE(y, i * 7 + 4, 3);
  });
  return { netlist, nIn, nOut: 1, gates: b.gates.length };
}

/** Reference evaluator for NAND-only netlists (TAP-02 §4, §5). `inputs` is a byte. Returns the output bits. */
function evaluate(netlist, nIn, nOut, inputs) {
  const s = [0, 1];
  for (let i = 0; i < nIn; i++) s.push((inputs >> i) & 1);
  for (let p = 0; p < netlist.length; p += 7) {
    if (netlist[p] !== 0x00) throw new Error("only NAND is supported here");
    const a = netlist.readUIntBE(p + 1, 3), c = netlist.readUIntBE(p + 4, 3);
    if (a >= s.length || c >= s.length) throw new Error("NAND: future signal");
    s.push(1 - (s[a] & s[c]));
  }
  return s.slice(s.length - nOut);
}

/** What the rules say directly, without the circuit: used to check the compiled netlist on all 256 inputs. */
function intended(preset, inputs) {
  const has = (f) => ((inputs >> INPUTS.indexOf(f)) & 1) === 1;
  return preset.blocks.some((r) => r.when.every(has)) ? 0 : 1;
}

module.exports = { INPUTS, PRESETS, compile, evaluate, intended };

if (require.main === module) {
  for (const [key, p] of Object.entries(PRESETS)) {
    const c = compile(p);
    let ok = 0;
    for (let x = 0; x < 256; x++) if (evaluate(c.netlist, c.nIn, c.nOut, x)[0] === intended(p, x)) ok++;
    console.log(`${key}: ${p.name}, ${c.gates} NAND gates, ${ok}/256 inputs match the rules`);
    console.log(`  netlist 0x${c.netlist.toString("hex")}`);
  }
}
