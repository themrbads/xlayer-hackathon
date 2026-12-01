import { describe, expect, it } from "vitest";
import { activityEntries, humanize } from "./activity";
import { tokenHue, tokenLetters } from "./ui/components";
import type { ActivityItem, View } from "./types";
import { short } from "./words";

const OWNER = "0x1111111111111111111111111111111111111111";
const GUARD = "0x2222222222222222222222222222222222222222";
const VAULT = "0x3333333333333333333333333333333333333333";
const FRIEND = "0x4444444444444444444444444444444444444444";
const TWIN = "0x4444400000000000000000000000000000444444";

const view = (activity: ActivityItem[], actions: View["actions"] = []): View => ({
  owner: OWNER, guardian: GUARD, delay: 120, frozen: false, ownerUnfreeze: false, guardianUnfreeze: false,
  recipients: [], counterparties: [], tokens: {}, actions, approvals: [], policy: null, activity,
  agent: false, version: 2, twins: {}, now: 1000, readAt: 0,
});
const ev = (name: string, args: any, i = 0): ActivityItem => ({ key: `0xabc${i}-${i}`, name, args, block: 1n, time: 900 });
const run = (activity: ActivityItem[], actions: View["actions"] = []) =>
  activityEntries({ view: view(activity, actions), vault: VAULT, now: 1000, meta: () => ({ symbol: "OKB", decimals: 18 }), label: short, at: String });
const one = (name: string, args: any, actions: View["actions"] = []) => run([ev(name, args)], actions)[0];

describe("activity rows for version 2 events", () => {
  it("a held look-alike: plain title, danger, both addresses, in Waiting, points to the open item", () => {
    const action = { id: 5n, kind: 0, token: "0x0", to: TWIN, amount: 1n, duration: 0n, data: "0x", eta: 1100, done: false, cancelled: false, held: true };
    const e = one("LookalikeHeld", { id: 5n, to: TWIN, twin: FRIEND }, [action]);
    expect(e.title).toBe("Look-alike address held for the guardian");
    expect(e.tone).toBe("danger");
    expect(e.groups).toEqual(["waiting"]);
    expect(e.detail).toContain(short(TWIN));
    expect(e.detail).toContain(short(FRIEND));
    expect(e.detail).toContain("#5");
    expect(e.open).toBe(5n);
  });
  it("a held look-alike that is already done does not point anywhere", () => {
    const action = { id: 5n, kind: 0, token: "0x0", to: TWIN, amount: 1n, duration: 0n, data: "0x", eta: 1100, done: true, cancelled: false, held: false };
    expect(one("LookalikeHeld", { id: 5n, to: TWIN, twin: FRIEND }, [action]).open).toBeUndefined();
  });
  it("a saved look-alike is a danger row under Rules", () => {
    const e = one("LookalikeSaved", { to: TWIN, twin: FRIEND });
    expect(e.title).toBe("A look-alike address was saved");
    expect(e.tone).toBe("danger");
    expect(e.groups).toEqual(["rules"]);
  });
  it("a release is the guardian's, under Waiting and Guardian", () => {
    const e = one("Released", { id: 7n, by: GUARD });
    expect(e.title).toBe("Guardian released a held send");
    expect(e.tone).toBe("guard");
    expect(e.groups).toEqual(["waiting"]);
    expect(e.byGuardian).toBe(true);
    expect(e.detail).toContain("#7");
  });
  it("agent mode on and off, under Rules; the guardian's switch counts as the guardian's", () => {
    const on = one("AgentModeSet", { on: true, by: GUARD });
    expect(on.title).toBe("Agent mode turned on");
    expect(on.tone).toBe("guard");
    expect(on.groups).toEqual(["rules"]);
    expect(on.byGuardian).toBe(true);
    const off = one("AgentModeSet", { on: false, by: VAULT });
    expect(off.title).toBe("Agent mode turned off");
    expect(off.by).toBeUndefined(); // the vault ran a change that waited; no "0x3333…" badge
  });
  it("no row ever shows a raw camelCase name", () => {
    const names = ["LookalikeHeld", "LookalikeSaved", "Released", "AgentModeSet", "SomethingBrandNew", "PolicySet", "MaxApprovalDurationSet"];
    for (const n of names) expect(one(n, { on: true, by: OWNER }).title).not.toMatch(/[a-z][A-Z]/);
    expect(one("SomethingBrandNew", {}).title).toBe("Something brand new");
  });
});

describe("humanize", () => {
  it("splits words and keeps the first capital", () => {
    expect(humanize("MaxApprovalDurationSet")).toBe("Max approval duration set");
    expect(humanize("NFTMinted")).toBe("Nft minted");
    expect(humanize("")).toBe("Something happened");
  });
});

describe("token avatar", () => {
  it("is the same for the same ticker in any case, and different tickers usually differ", () => {
    expect(tokenHue("okb")).toBe(tokenHue("OKB"));
    expect(tokenHue("OKB")).not.toBe(tokenHue("USDT"));
    expect(tokenLetters("okb")).toBe("OKB");
    expect(tokenLetters("USDT")).toBe("US");
    expect(tokenLetters("$", 2)).toBe("?");
  });
});
