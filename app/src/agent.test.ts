import { describe, expect, it } from "vitest";
import { agentFeed, agentSince, agentTotals, byAgent } from "./agent";
import { activityEntries } from "./activity";
import type { ActionRow, ActivityItem, View } from "./types";
import { short } from "./words";

const AGENT = "0x1111111111111111111111111111111111111111";
const GUARD = "0x2222222222222222222222222222222222222222";
const VAULT = "0x3333333333333333333333333333333333333333";
const ACME = "0xb3F5Ef7241EdddF61b9E4A1c70A98417ee5EED82";
const BRIGHT = "0x3E17A77130Ab967803790c6fb5C4b70C2268414D";
const FAKE = "0xb3F55c41fa5eeecdA025F9a74392Bfa45565ed82";
const NATIVE = "0x0000000000000000000000000000000000000000";
const OKB = 10n ** 18n;

// events newest first, as the app keeps them; `tx` makes events share a transaction
const ev = (name: string, args: any, block: number, tx = `0x${block}`, i = 0): ActivityItem => ({ key: `${tx}-${i}`, name, args, block: BigInt(block), time: 1000 + block });
const view = (activity: ActivityItem[], actions: ActionRow[] = [], agent = true): View => ({
  owner: AGENT as any, guardian: GUARD as any, delay: 3600, frozen: false, ownerUnfreeze: false, guardianUnfreeze: false,
  recipients: [], counterparties: [], tokens: {}, actions, approvals: [], policy: null, activity,
  agent, version: 2, twins: {}, now: 2000, readAt: 0,
});
const names: Record<string, string> = { [ACME.toLowerCase()]: "Acme Hosting", [BRIGHT.toLowerCase()]: "Bright Design" };
const label = (a: string) => names[a.toLowerCase()] ?? short(a);
const feedOf = (v: View, now = 2000) => agentFeed({ view: v, now, meta: () => ({ symbol: "OKB", decimals: 18 }), label, at: (t) => `t${t}` });
const held = (over: Partial<ActionRow> = {}): ActionRow => ({ id: 1n, kind: 0, token: NATIVE, to: FAKE, amount: 93n * OKB / 10n, duration: 0n, data: "0x", eta: 5000, done: false, cancelled: false, held: true, ...over });

// the demo run: the vault is made in agent mode (setup tx 0x1 also saves Acme and Bright "by" the owner),
// the agent pays two invoices, then a poisoned email makes it send everything to a look-alike of Acme
const setup = [ev("RecipientAdded", { to: BRIGHT, activeAt: 1001, by: AGENT }, 1, "0x1", 3), ev("RecipientAdded", { to: ACME, activeAt: 1001, by: AGENT }, 1, "0x1", 2), ev("AgentModeSet", { on: true, by: AGENT }, 1, "0x1", 1)];
const paid = [ev("Sent", { token: NATIVE, to: BRIGHT, amount: 3n * OKB / 10n }, 5), ev("Sent", { token: NATIVE, to: ACME, amount: 4n * OKB / 10n }, 4)];
const poisoned = [ev("LookalikeHeld", { id: 1n, to: FAKE, twin: ACME }, 6, "0x6", 1), ev("Queued", { id: 1n, kind: 0, token: NATIVE, to: FAKE, amount: 93n * OKB / 10n, eta: 5000, by: AGENT }, 6, "0x6", 0)];

describe("agent mode: when it started", () => {
  it("is undefined for a vault that is not in agent mode", () => {
    expect(agentSince(view(setup, [], false))).toBeUndefined();
    expect(feedOf(view([...paid, ...setup], [], false))).toEqual([]);
  });
  it("comes from the AgentModeSet event: block, time and transaction", () => {
    expect(agentSince(view(setup))).toMatchObject({ known: true, block: 1n, time: 1001, tx: "0x1", by: AGENT });
  });
  it("is unknown (but on) when the switch is older than the history read", () => {
    expect(agentSince(view(paid))).toEqual({ known: false });
    expect(feedOf(view(paid))).toHaveLength(2);
  });
  it("the setup's own saved addresses are not the agent's doing, later sends are", () => {
    const v = view([...paid, ...setup]);
    expect(byAgent(v, setup[0])).toBe(false);
    expect(byAgent(v, paid[0])).toBe(true);
  });
  it("guardian actions are never the agent's", () => {
    const v = view([ev("Frozen", { by: GUARD }, 9), ...setup]);
    expect(byAgent(v, v.activity[0])).toBe(false);
  });
});

describe("agent feed", () => {
  it("fast payments read as instant, newest first", () => {
    const f = feedOf(view([...paid, ...setup]));
    expect(f.map((x) => x.title)).toEqual(["Paid 0.3 OKB to Bright Design", "Paid 0.4 OKB to Acme Hosting"]);
    expect(f[0].verdict).toMatchObject({ text: "Instant", tone: "safe" });
    expect(f[0].outcome).toBe("paid");
  });
  it("the poisoned send is held as a look-alike of the address it imitates, and points to the open item", () => {
    const f = feedOf(view([...poisoned, ...paid, ...setup], [held()]));
    expect(f[0].title).toBe(`Asked to send 9.3 OKB to ${short(FAKE)}`);
    expect(f[0].verdict).toMatchObject({ text: "Held: look-alike of Acme Hosting", tone: "danger" });
    expect(f[0].outcome).toBe("held");
    expect(f[0].open).toBe(1n);
    expect(f[0].trail.at(-1)?.text).toContain("Waiting for the guardian");
    expect(agentTotals(f)).toEqual({ paid: 2, waiting: 0, held: 1, stopped: 0 });
  });
  it("after the guardian cancels: still says it was held, then cancelled by the guardian, nothing left", () => {
    const cancel = ev("Cancelled", { id: 1n, by: GUARD }, 8);
    const f = feedOf(view([cancel, ...poisoned, ...paid, ...setup], [held({ cancelled: true })]));
    expect(f).toHaveLength(3); // the guardian's cancel is part of the agent's request, not a row of its own
    expect(f[0].verdict.text).toBe("Held: look-alike of Acme Hosting");
    expect(f[0].outcome).toBe("cancelled");
    expect(f[0].open).toBeUndefined();
    expect(f[0].trail.at(-1)?.text).toBe("Cancelled by the guardian, t1008. Nothing left the vault.");
    expect(agentTotals(f).stopped).toBe(1);
  });
  it("a send to a new address waits; once it ran from the queue it is not counted twice", () => {
    const DELTA = "0xC1a431402E6E9E557f41D175A82Bc1ff8728e234";
    const q = ev("Queued", { id: 2n, kind: 0, token: NATIVE, to: DELTA, amount: OKB / 4n, eta: 4600, by: AGENT }, 7);
    const saved = ev("RecipientAdded", { to: DELTA, activeAt: 4600, by: AGENT }, 6);
    let f = feedOf(view([q, saved, ...setup], [held({ id: 2n, to: DELTA, amount: OKB / 4n, eta: 4600, held: false })]));
    expect(f[0].verdict).toMatchObject({ text: "Waits 60 minutes", tone: "wait" });
    expect(f[0].why).toContain("only just saved");
    expect(f[1]).toMatchObject({ title: `Saved a new address: ${short(DELTA)}`, outcome: "saved" });
    expect(f[1].verdict.text).toMatch(/^Usable after/);
    // an hour later anyone runs it: the Sent comes in the same transaction as Executed
    const ran = [ev("Sent", { token: NATIVE, to: DELTA, amount: OKB / 4n }, 9, "0x9", 1), ev("Executed", { id: 2n, by: AGENT }, 9, "0x9", 2)];
    f = feedOf(view([...ran, q, saved, ...setup], [held({ id: 2n, to: DELTA, eta: 4600, held: false, done: true })]), 5000);
    expect(f.filter((x) => x.outcome === "paid")).toHaveLength(0);
    expect(f[0].outcome).toBe("ran");
    expect(f[1].verdict.text).toBe("Usable now");
  });
  it("an approval the agent asks for always waits, and says why", () => {
    const q = ev("Queued", { id: 3n, kind: 1, token: NATIVE, to: ACME, amount: OKB, eta: 5000, by: AGENT }, 7);
    const f = feedOf(view([q, ...setup], [held({ id: 3n, kind: 1, to: ACME, held: false })]));
    expect(f[0].title).toBe("Asked to let Acme Hosting spend up to 1 OKB");
    expect(f[0].why).toBe("Approvals asked by an AI agent always wait.");
  });
});

describe("Activity rows carry the AI agent tag", () => {
  it("rows the agent did are tagged, the setup and the guardian are not", () => {
    const cancel = ev("Cancelled", { id: 1n, by: GUARD }, 8);
    const v = view([cancel, ...poisoned, ...paid, ...setup], [held({ cancelled: true })]);
    const rows = activityEntries({ view: v, vault: VAULT, now: 2000, meta: () => ({ symbol: "OKB", decimals: 18 }), label, at: String });
    const tagged = rows.filter((r) => r.agent).map((r) => r.title);
    expect(tagged).toEqual([`Send 9.3 OKB to ${short(FAKE)}`, "Sent 0.3 OKB to Bright Design", "Sent 0.4 OKB to Acme Hosting"]);
    expect(rows.find((r) => r.title.startsWith("Saved address Acme"))?.agent).toBeUndefined();
  });
  it("no tag at all when the vault is not in agent mode", () => {
    const v = view([...paid, ...setup], [], false);
    const rows = activityEntries({ view: v, vault: VAULT, now: 2000, meta: () => ({ symbol: "OKB", decimals: 18 }), label, at: String });
    expect(rows.some((r) => r.agent)).toBe(false);
  });
});
