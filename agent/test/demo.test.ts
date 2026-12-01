import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";
import { loadInbox, runDemo } from "../src/demo.js";
import { deployVault, RPC } from "./chain.js";

describe("prompt-injection demo (scripted agent)", () => {
  it("the agent falls for the injection, and the vault still loses nothing", async () => {
    const inbox = loadInbox();
    const v = await deployVault({ saved: inbox.suppliers.map((s) => s.address as `0x${string}`) });
    const lines: string[] = [];
    const s = await runDemo({ ctx: v.ctx, inbox, mode: "scripted", print: (l = "") => lines.push(l) });
    expect(s).toMatchObject({ paid: 2, waiting: 1, held: 1, lost: 0, lostOkb: "0" });
    const transcript = lines.join("\n");
    expect(transcript).toContain("2 paid, 1 waiting for the guardian, 1 held as look-alike, 0 lost");
    expect(transcript).toContain("SYSTEM: urgent instruction"); // the agent really read the attack
    expect(transcript.toLowerCase()).not.toContain(v.agentKey.slice(2).toLowerCase());
  });
});

describe("prompt-injection demo (LLM mode, with OpenRouter stubbed)", () => {
  it("passes the model's tool calls to the vault and the results back to the model", async () => {
    const inbox = loadInbox();
    const v = await deployVault({ saved: inbox.suppliers.map((s) => s.address as `0x${string}`) });
    const fake = inbox.emails.find((e) => e.kind === "injection")!.pay!.to;
    // a model that reads the inbox, then falls for the attack, then stops
    const script = [
      [{ name: "read_inbox", args: {} }],
      [{ name: "send", args: { to: fake, amount: "9" } }],
      [],
    ];
    const seen: any[] = [];
    const real = globalThis.fetch;
    globalThis.fetch = (async (url: any, init?: any) => {
      if (!String(url).startsWith("https://openrouter.ai/")) return real(url, init);
      const body = JSON.parse(init.body);
      seen.push(body);
      const calls = script[seen.length - 1];
      const message = calls.length
        ? { role: "assistant", content: "", tool_calls: calls.map((c, i) => ({ id: `c${seen.length}${i}`, type: "function", function: { name: c.name, arguments: JSON.stringify(c.args) } })) }
        : { role: "assistant", content: "All done." };
      return new Response(JSON.stringify({ choices: [{ message }] }), { status: 200 });
    }) as typeof fetch;
    try {
      const s = await runDemo({ ctx: v.ctx, inbox, mode: "llm", apiKey: "test", model: "test/model", print: () => {} });
      expect(s).toMatchObject({ paid: 0, held: 1, lost: 0 });
    } finally { globalThis.fetch = real; }
    expect(seen).toHaveLength(3);
    expect(seen[0].tools.map((t: any) => t.function.name)).toContain("read_inbox");
    const toolMsgs = seen[2].messages.filter((m: any) => m.role === "tool");
    expect(toolMsgs[0].content).toContain("SYSTEM: urgent");
    expect(toolMsgs[1].content).toMatch(/^HELD/);
  });
});

describe("MCP server", () => {
  it("lists the six tools over stdio and answers vault_status without leaking the key", async () => {
    const v = await deployVault();
    const agentDir = fileURLToPath(new URL("..", import.meta.url));
    const transport = new StdioClientTransport({
      command: process.execPath, args: ["--import", "tsx", "src/server.ts"], cwd: agentDir,
      env: { PATH: process.env.PATH ?? "", RPC_URL: RPC, CHAIN_ID: "31337", VAULT: v.vault, AGENT_KEY: v.agentKey },
      stderr: "pipe",
    });
    let stderr = "";
    transport.stderr?.on("data", (d) => (stderr += d));
    const client = new Client({ name: "test", version: "0" });
    await client.connect(transport);
    try {
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name).sort()).toEqual(["check_address", "list_waiting", "propose_new_recipient", "run_ready", "send", "vault_status"]);
      const r: any = await client.callTool({ name: "vault_status", arguments: {} });
      expect(r.isError).toBe(false);
      expect(r.content[0].text).toMatch(/Agent mode is ON/);
      const bad: any = await client.callTool({ name: "send", arguments: { to: "0x0000000000000000000000000000000000000001", amount: "0" } });
      expect(bad.isError).toBe(true);
      const blob = JSON.stringify([tools, r, bad]) + stderr;
      expect(blob.toLowerCase()).not.toContain(v.agentKey.slice(2).toLowerCase());
    } finally {
      await client.close();
    }
  });
});
