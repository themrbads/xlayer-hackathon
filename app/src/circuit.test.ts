import { describe, expect, it } from "vitest";
import { compareAnswers, compile, decode, depths, encode, evaluate, firedRules, intended, knownPreset, PRESETS } from "./circuit";
// The contracts' own compiler and evaluator, so the browser port is checked against the source of truth.
// @ts-expect-error plain CommonJS file with no types
import policy from "../../contracts/circuits/policy.js";

// From `node contracts/circuits/policy.js`: the exact bytes taped out on X Layer.
const STANDARD = "0x000000020000030000000a00000a000000040000040000000b00000b0000000c00000d000000060000050000000f00000f0000000e00000e0000001000001000000011000012000000130000130000000900000900000014000015000000080000030000001700001700000016000016000000180000180000001900001a000000080000070000001c00001c0000001b00001b0000001d00001d0000001e00001f00000020000020";
const STRICT = "0x00000004000004000000030000030000000a00000b0000000c00000c000000020000020000000d00000e0000000f00000f000000050000050000001000001100000012000012000000090000090000001300001400000015000015000000070000070000001600001700000018000018";

describe("policy circuits", () => {
  it("compiles the presets to the same netlists as the contracts' compiler", () => {
    expect(compile(PRESETS[0]).netlist).toBe(STANDARD);
    expect(compile(PRESETS[1]).netlist).toBe(STRICT);
    for (const p of PRESETS) expect(compile(p).netlist).toBe("0x" + policy.compile(policy.PRESETS[p.key]).netlist.toString("hex"));
  });

  it("has the same rule tables as policy.js", () => {
    for (const p of PRESETS) expect(p.blocks).toEqual(policy.PRESETS[p.key].blocks);
  });

  it("counts the gates", () => {
    expect(compile(PRESETS[0]).gates.length).toBe(24);
    expect(compile(PRESETS[1]).gates.length).toBe(16);
  });

  for (const p of PRESETS) {
    it(`${p.name}: the browser evaluator matches the written rules on all 256 inputs`, () => {
      const gates = decode(compile(p).netlist, 8);
      const raw = policy.compile(policy.PRESETS[p.key]).netlist; // a Buffer
      for (let x = 0; x < 256; x++) {
        const { outputs, signals } = evaluate(gates, 8, 1, x);
        expect(outputs[0]).toBe(intended(p, x));
        expect(outputs[0]).toBe(policy.evaluate(raw, 8, 1, x)[0]);
        expect(signals.length).toBe(2 + 8 + gates.length);
        expect(firedRules(p, x).length === 0).toBe(outputs[0] === 1);
      }
    });
  }

  it("recognises a known netlist and nothing else", () => {
    expect(knownPreset(STANDARD as any)?.key).toBe("standard");
    expect(knownPreset(STRICT.toUpperCase().replace("0X", "0x") as any)?.key).toBe("strict");
    expect(knownPreset(encode([[2, 3]]))).toBeUndefined();
  });

  it("refuses broken netlists", () => {
    expect(() => decode("0x0000", 8)).toThrow();
    expect(() => decode("0x01000002000003", 8)).toThrow(/NAND/);
    expect(() => decode(encode([[2, 10]]), 8)).toThrow(/does not exist/);
  });

  it("lays gates out by depth", () => {
    const d = depths(decode(STANDARD as any, 8), 8);
    expect(d.slice(0, 10).every((x) => x === 0)).toBe(true);
    expect(Math.max(...d)).toBeGreaterThan(3);
  });
});

describe("comparing the browser's answer with the chain's", () => {
  it("waits for the chain's answer to the byte on screen, and ignores an answer to an older byte", () => {
    // a fact switched from byte 0 to byte 4: the browser has its new answer, the chain only its old one
    expect(compareAnswers(0, { input: 0, out: 1 }, 4)).toEqual({ chain: "asking", match: null });
    expect(compareAnswers(0, null, 4)).toEqual({ chain: "asking", match: null });
    expect(compareAnswers(1, { input: 4, out: 1 }, null)).toEqual({ chain: "asking", match: null });
  });
  it("compares once the chain answered the same byte", () => {
    expect(compareAnswers(0, { input: 4, out: 0 }, 4)).toEqual({ chain: 0, match: true });
    expect(compareAnswers(1, { input: 4, out: 0 }, 4)).toEqual({ chain: 0, match: false });
    expect(compareAnswers(null, { input: 4, out: 0 }, 4)).toEqual({ chain: 0, match: null });
  });
  it("reports a processor that did not answer without calling it a mismatch", () => {
    expect(compareAnswers(1, { input: 4, out: "error" }, 4)).toEqual({ chain: "error", match: null });
  });
});
