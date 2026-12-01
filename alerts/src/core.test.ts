import { describe as suite, expect, it } from "vitest";
import { encodeAbiParameters, encodeEventTopics, parseAbiParameters } from "viem";
import { vaultAbi } from "./abi";
import { poll, span, type Config } from "./core";

const A = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const B = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const VAULT = "0x5FbDB2315678afecb367f032d93F642f64180aa3";
const NATIVE = "0x0000000000000000000000000000000000000000";

function log(eventName: string, args: Record<string, unknown>, blockNumber = "0x10") {
  const ev: any = vaultAbi.find((x: any) => x.type === "event" && x.name === eventName);
  const topics = encodeEventTopics({ abi: vaultAbi, eventName: eventName as any, args: args as any });
  const nonIndexed = ev.inputs.filter((i: any) => !i.indexed);
  const data = encodeAbiParameters(nonIndexed, nonIndexed.map((i: any) => args[i.name] as any));
  return { address: VAULT, topics, data, blockNumber };
}

function fakeChain(logs: any[], blockTime = 1_000_000) {
  const sent: any[] = [];
  const fetchImpl = (async (url: string, init: any) => {
    const body = JSON.parse(init.body);
    if (String(url).includes("api.telegram.org")) { sent.push(body); return { ok: true, status: 200, json: async () => ({}) }; }
    const result =
      body.method === "eth_blockNumber" ? "0x20"
      : body.method === "eth_getLogs" ? logs
      : body.method === "eth_getBlockByNumber" ? { timestamp: "0x" + blockTime.toString(16) }
      : "0x";
    return { ok: true, status: 200, json: async () => ({ result }) };
  }) as any;
  const cfg: Config = { rpcUrl: "http://node", vault: VAULT, appUrl: "https://app.example/", chainId: 1952, botToken: "TEST", chatIds: ["1", "2"], fetchImpl };
  return { cfg, sent };
}

suite("alerts", () => {
  it("tells both people when a send is queued, in plain words", async () => {
    const t = 1_000_000;
    const { cfg, sent } = fakeChain([log("Queued", { id: 1n, kind: 0, token: NATIVE, to: B, amount: 10n ** 18n, eta: BigInt(t + 120), by: A })], t);
    const r = await poll(cfg, 15);
    expect(r).toEqual({ lastBlock: 32, sent: 1 });
    expect(sent).toHaveLength(2); // one message per chat
    expect(sent[0].text).toContain("ACTION WAITING");
    expect(sent[0].text).toContain("Send 1 OKB to " + B);
    expect(sent[0].text).toContain("2 minutes");
    expect(sent[0].text).toContain("https://app.example/?v=" + VAULT + "&n=1952&tab=home");
    expect(sent[0].reply_markup.inline_keyboard[0][0]).toEqual({ text: "Open and stop it", url: "https://app.example/?v=" + VAULT + "&n=1952&tab=home" });
    expect(sent.map((s) => s.chat_id)).toEqual(["1", "2"]);
  });
  it("warns about a new saved address that has to wait, and ignores the ones saved at creation", async () => {
    const t = 1_000_000;
    const { cfg, sent } = fakeChain([
      log("RecipientAdded", { to: B, activeAt: BigInt(t), by: A }),
      log("RecipientAdded", { to: A, activeAt: BigInt(t + 86400), by: A }),
    ], t);
    const r = await poll(cfg, 15);
    expect(r.sent).toBe(1);
    expect(sent[0].text).toContain("New saved address waiting");
    expect(sent[0].text).toContain("24 hours");
  });
  it("reports freeze, cancel and key changes", async () => {
    const { cfg, sent } = fakeChain([log("Frozen", { by: A }), log("Cancelled", { id: 3n, by: B }), log("GuardianSet", { guardian: B })]);
    await poll(cfg, 15);
    const texts = sent.filter((_, i) => i % 2 === 0).map((s) => s.text);
    expect(texts[0]).toContain("FROZEN");
    expect(texts[1]).toContain("cancelled");
    expect(texts[2]).toContain("guardian key was changed");
  });
  it("does nothing when there are no new blocks", async () => {
    const { cfg, sent } = fakeChain([]);
    expect(await poll(cfg, 32)).toEqual({ lastBlock: 32, sent: 0 });
    expect(sent).toHaveLength(0);
  });
  it("keeps the bot token out of the message text", async () => {
    const { cfg, sent } = fakeChain([log("Frozen", { by: A })]);
    await poll(cfg, 15);
    expect(JSON.stringify(sent)).not.toContain("TEST");
  });
  it("formats time spans", () => {
    expect([span(45), span(120), span(7200), span(86400 * 3)]).toEqual(["45 seconds", "2 minutes", "2 hours", "3 days"]);
  });
  it("reads a version 2 vault by walking its trail, and shouts about a held look-alike", async () => {
    const t = 1_000_000;
    const TWIN = "0x3c440000000000000000000000000000000093bc";
    // events in blocks 0x18 and 0x1c; block 0x1c points back to 0x18, which points back to 0x05 (already seen)
    const byBlock: Record<string, any[]> = {
      "0x18": [log("Trail", { previousBlock: 5n }, "0x18"), log("RecipientAdded", { to: B, activeAt: BigInt(t + 600), by: A }, "0x18")],
      "0x1c": [log("Trail", { previousBlock: 0x18n }, "0x1c"), log("Queued", { id: 2n, kind: 0, token: NATIVE, to: TWIN, amount: 10n ** 17n, eta: BigInt(t + 120), by: A }, "0x1c"),
        log("LookalikeHeld", { id: 2n, to: TWIN, twin: B }, "0x1c")],
    };
    const asked: string[] = [];
    const { cfg, sent } = fakeChain([], t);
    const base = cfg.fetchImpl!;
    cfg.fetchImpl = (async (url: string, init: any) => {
      const body = JSON.parse(init.body);
      if (body.method === "eth_call") return { ok: true, status: 200, json: async () => ({ result: "0x" + "1c".padStart(64, "0") }) };
      if (body.method === "eth_getLogs") { asked.push(body.params[0].fromBlock); return { ok: true, status: 200, json: async () => ({ result: byBlock[body.params[0].fromBlock] ?? [] }) }; }
      return base(url, init);
    }) as any;
    const r = await poll(cfg, 0x10);
    expect(asked).toEqual(["0x1c", "0x18"]); // two requests, not one per 100 blocks
    expect(r.sent).toBe(3);
    const texts = sent.filter((m) => m.chat_id === "1").map((m) => m.text);
    expect(texts[0]).toContain("New saved address waiting");
    expect(texts[1]).toContain("ACTION WAITING");
    expect(texts[2]).toContain("LOOK-ALIKE ADDRESS");
    expect(texts[2]).toContain(B);
    expect(texts[2]).toContain("will NOT run until the guardian releases it");
  });
});
