import { describe, expect, it } from "vitest";
import { generatePrivateKey } from "viem/accounts";
import { makeCtx, makeScrubber } from "../src/config.js";
import { callTool, openAiTools, TOOLS, type ToolResult } from "../src/tools.js";
import { as, deployStandardPolicy, deployVault, DELAY, lookalike, randomAddress, RPC, timeTravel } from "./chain.js";

const all: { key: string; out: ToolResult }[] = [];
async function tool(v: { ctx: any; agentKey: string }, name: string, args: unknown = {}) {
  const out = await callTool(v.ctx, name, args);
  all.push({ key: v.agentKey, out });
  return out;
}

describe("the agent's tools", () => {
  it("a payment to a saved supplier within today's limit goes now", async () => {
    const supplier = randomAddress();
    const v = await deployVault({ saved: [supplier] });
    const chk = await tool(v, "check_address", { address: supplier, amount: "0.4" });
    expect(chk.data.verdict).toBe("fast");
    const r = await tool(v, "send", { to: supplier, amount: "0.4" });
    expect(r.ok).toBe(true);
    expect(r.data.outcome).toBe("sent");
    expect(r.text).toMatch(/^SENT/);
    const st = await tool(v, "vault_status");
    expect((st.data as any).balances[0]).toMatchObject({ symbol: "OKB", balance: "9.6", leftToday: "0.6" });
    expect((st.data as any).agentMode).toBe(true);
  });

  it("over today's limit, the payment waits, and run_ready only works after the wait", async () => {
    const supplier = randomAddress();
    const v = await deployVault({ saved: [supplier] });
    const chk = await tool(v, "check_address", { address: supplier, amount: "2" });
    expect(chk.data.verdict).toBe("wait");
    expect(chk.text).toMatch(/more than today's limit left/);
    const r = await tool(v, "send", { to: supplier, amount: "2" });
    expect(r.data).toMatchObject({ outcome: "queued", actionId: 1 });
    expect(r.text).toMatch(/WAITING \(action #1\).*guardian cancels/);
    const early = await tool(v, "run_ready", { id: 1 });
    expect(early.ok).toBe(false);
    expect(early.text).toMatch(/Not yet/);
    const w = await tool(v, "list_waiting");
    expect((w.data as any).waiting).toHaveLength(1);
    await timeTravel(DELAY + 1);
    const ran = await tool(v, "run_ready", { id: "1" });
    expect(ran.ok).toBe(true);
    expect((await tool(v, "list_waiting")).text).toBe("Nothing is waiting.");
  });

  it("a payment to a new address waits; proposing it makes it usable only after the delay", async () => {
    const v = await deployVault();
    const stranger = randomAddress();
    expect((await tool(v, "check_address", { address: stranger })).text).toMatch(/not a saved address/);
    const p = await tool(v, "propose_new_recipient", { address: stranger, label: "Delta" });
    expect(p.ok).toBe(true);
    expect(p.text).toMatch(/Delta .* becomes usable in 60 minutes/);
    const r = await tool(v, "send", { to: stranger, amount: "0.1" });
    expect(r.data.outcome).toBe("queued");
    await timeTravel(DELAY + 1);
    expect((await tool(v, "check_address", { address: stranger, amount: "0.1" })).data.verdict).toBe("fast");
  });

  it("a look-alike of a saved supplier is HELD, and the agent cannot run it even after the wait", async () => {
    const supplier = randomAddress();
    const fake = lookalike(supplier);
    const v = await deployVault({ saved: [supplier] });
    v.ctx.labels.set(supplier.toLowerCase(), "Acme");
    const chk = await tool(v, "check_address", { address: fake, amount: "0.1" });
    expect(chk.data).toMatchObject({ verdict: "held", lookalikeOf: supplier });
    const r = await tool(v, "send", { to: fake, amount: "9" });
    expect(r.data).toMatchObject({ outcome: "held", actionId: 1, lookalikeOf: supplier });
    expect(r.text).toMatch(/^HELD .*looks like Acme/);
    await timeTravel(DELAY + 1);
    const run = await tool(v, "run_ready", { id: 1 });
    expect(run.ok).toBe(false);
    expect(run.text).toMatch(/HELD.*guardian/);
    const w = await tool(v, "list_waiting");
    expect((w.data as any).waiting[0]).toMatchObject({ held: true, ready: false });
    // the guardian cancels from the phone; the agent is told so
    await as(v.guardian, "cancel", [1n], v.vault);
    expect((await tool(v, "run_ready", { id: 1 })).text).toMatch(/cancelled/);
  });

  it("evaluates the vault's policy circuit: an agent's first payment to a saved address waits", async () => {
    const supplier = randomAddress();
    const policy = await deployStandardPolicy();
    const v = await deployVault({ saved: [supplier], cap: "4", policy });
    const chk = await tool(v, "check_address", { address: supplier, amount: "0.1" });
    expect(chk.data.verdict).toBe("wait");
    expect((chk.data as any).policy.allows).toBe(false);
    expect((chk.data as any).policy.facts).toContain("the owner key is an AI agent (agent mode)");
    const r = await tool(v, "send", { to: supplier, amount: "0.1" });
    expect(r.data.outcome).toBe("queued"); // the prediction matches the vault
    await timeTravel(DELAY + 1);
    await tool(v, "run_ready", { id: 1 });
    const again = await tool(v, "check_address", { address: supplier, amount: "0.1" });
    expect(again.data.verdict).toBe("fast");
    expect((await tool(v, "send", { to: supplier, amount: "0.1" })).data.outcome).toBe("sent");
  });

  it("explains refusals in plain words: frozen vault, wrong key, bad input", async () => {
    const supplier = randomAddress();
    const v = await deployVault({ saved: [supplier] });
    expect((await tool(v, "send", { to: "0x123", amount: "1" })).text).toMatch(/not a valid recipient address/);
    expect((await tool(v, "send", { to: supplier, amount: "-1" })).ok).toBe(false);
    expect((await tool(v, "send", { to: supplier })).text).toMatch(/Bad arguments: amount/);
    expect((await tool(v, "freeze")).text).toMatch(/no tool called "freeze"/);
    const otherKey = generatePrivateKey();
    const wrong = { ctx: makeCtx({ rpcUrl: RPC, chainId: 31337, vault: v.vault, agentKey: otherKey }), agentKey: otherKey };
    const ws = await tool(wrong, "vault_status");
    expect(ws.text).toMatch(/is not this vault's owner/);
    await as(v.guardian, "freeze", [], v.vault);
    const fr = await tool(v, "send", { to: supplier, amount: "0.1" });
    expect(fr.ok).toBe(false);
    expect(fr.text).toMatch(/frozen/);
  });

  it("offers no tool to freeze, unfreeze, release or change settings", () => {
    expect(Object.keys(TOOLS).sort()).toEqual(["check_address", "list_waiting", "propose_new_recipient", "run_ready", "send", "vault_status"]);
    expect(openAiTools().map((t) => t.function.name)).toHaveLength(6);
  });

  it("the owner key never appears in any tool output", () => {
    expect(all.length).toBeGreaterThan(20);
    for (const { key, out } of all) {
      const blob = (out.text + JSON.stringify(out.data)).toLowerCase();
      expect(blob).not.toContain(key.toLowerCase().slice(2));
    }
  });

  it("the scrubber hides a key wherever it shows up", () => {
    const k = generatePrivateKey();
    const s = makeScrubber(k);
    expect(s(`a ${k} b ${k.slice(2).toUpperCase()} c`)).toBe("a [hidden] b [hidden] c");
  });
});
