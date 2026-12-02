// End-to-end check of "Verify this decision" and the address X-ray, in a real browser against a local test node.
// Needs: `npx hardhat compile` and `npx hardhat node` in ../contracts, and `npx vite preview --host 127.0.0.1 --port 4173` here.
// Deploys NetlistProcessor, tapes out the Standard circuit, makes a vault that uses it, then checks that the
// browser's answer and the chain's answer match for a fast send and a waiting one.
// SHOTS=1 also saves screenshots at 390 and 1280 px, light and dark, as e2e/verify-*.png (not committed).
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { encodeAbiParameters, encodeDeployData, encodeFunctionData, pad, parseEther, toHex, zeroAddress } from "viem";

const RPC = process.env.RPC || "http://127.0.0.1:8545";
const APP = process.env.APP || "http://127.0.0.1:4173/app/";
const policy = createRequire(import.meta.url)("../../contracts/circuits/policy.js");
const art = (n) => JSON.parse(readFileSync(new URL(`../../contracts/artifacts/contracts/${n}.sol/${n}.json`, import.meta.url)));
const rpc = (method, params = []) => fetch(RPC, { method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }).then((r) => r.json()).then((j) => { if (j.error) throw new Error(j.error.message); return j.result; });
const tx = async (o) => { const h = await rpc("eth_sendTransaction", [o]); const r = await rpc("eth_getTransactionReceipt", [h]); assert.equal(r.status, "0x1", "transaction failed"); return r; };

const [owner, guardian, friend, stranger] = await rpc("eth_accounts");

// 1. a TapeOut-style processor with the Standard circuit on it
const P = art("NetlistProcessor"), L = art("Latchkey");
const proc = (await tx({ from: owner, data: P.bytecode })).contractAddress;
const standard = policy.compile(policy.PRESETS.standard);
await tx({ from: owner, to: proc, data: encodeFunctionData({ abi: P.abi, functionName: "tapeout", args: ["0x" + standard.netlist.toString("hex"), 8, 1] }) });

// 2. a vault that asks it: 2 minute wait, 1 OKB a day, the friend saved from the start, 5 OKB inside
const made = await tx({ from: owner, data: encodeDeployData({ abi: L.abi, bytecode: L.bytecode,
  args: [owner, guardian, 120n, 7n * 86400n, [zeroAddress], [parseEther("1")], [friend], proc, 1n, false] }) });
const vault = made.contractAddress;
await tx({ from: owner, to: vault, value: toHex(parseEther("5")) });
console.log("vault", vault, "processor", proc);

// 3. an empty token transfer "from" the stranger to the vault, the way poisoning tokens fake it.
// A 26-byte contract that emits LOG3(topic0, topic1, topic2) with a zero amount, taken from the call data.
const emitter = (await tx({ from: owner, data: "0x600f80600b6000396000f3" + "60403560203560003560206000a300" })).contractAddress;
const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
await tx({ from: owner, to: emitter, data: TRANSFER + pad(stranger).slice(2) + pad(vault).slice(2) });

const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1000, height: 1400 } });
await page.route("http://127.0.0.1:8545/**", (r) => r.continue({ url: RPC }));
await page.exposeFunction("nodeRpc", (m, p) => rpc(m, p));
await page.addInitScript(({ owner }) => {
  window.ethereum = {
    request: async ({ method, params }) => {
      if (method === "eth_requestAccounts" || method === "eth_accounts") return [owner];
      if (method === "wallet_switchEthereumChain") return null;
      return window.nodeRpc(method, params);
    },
    on() {}, removeListener() {},
  };
}, { owner });

const T = 30000;
process.on("uncaughtException", async (e) => { await page.screenshot({ path: "e2e/verify-fail.png", fullPage: true }).catch(() => {}); console.error(e.message); process.exit(1); });
const see = (t) => page.getByText(t, { exact: false }).first().waitFor({ timeout: T });
const button = (t) => page.getByRole("button", { name: t });
const attr = (id, a) => page.getByTestId(id).first().getAttribute(a);
const settled = () => page.waitForFunction(() => document.querySelector('[data-testid="verify-match"]')?.getAttribute("data-match"), null, { timeout: T });

await page.goto(`${APP}?v=${vault}&b=0&n=31337&tab=send`);
await see("Money in the vault").catch(() => see("Send money out"));
await page.getByRole("tab", { name: /^Send/ }).click();

// 4. the X-ray on a saved address, then on the stranger who "sent" an empty transfer
await page.getByLabel("Send to").fill(stranger);
await page.waitForFunction(() => !document.querySelector('[data-testid="xray-verdict"]')?.textContent?.includes("Checking"), null, { timeout: T });
assert.equal(await attr("xray-verdict", "data-tone"), "danger", "empty transfer flagged");
await see("of them empty");
await page.getByLabel("Send to").fill(friend);
await page.waitForFunction(() => !document.querySelector('[data-testid="xray-verdict"]')?.textContent?.includes("Checking"), null, { timeout: T });
assert.equal(await attr("xray-verdict", "data-tone"), "safe", "saved address looks fine");

// 5. a fast send: 0.4 of a 1 OKB day to a saved address
await page.getByLabel("Amount").fill("0.4");
await see("Goes right away");
await button(/^Send 0.4 OKB now/).click();
await see("Check before you send");
await button(/Why right away/).click();
await settled();
assert.equal(await attr("verify-browser", "data-verdict"), "1", "browser: fast lane allowed");
assert.equal(await attr("verify-chain", "data-verdict"), "1", "chain: fast lane allowed");
assert.equal(await attr("verify-match", "data-match"), "true");
await see("Latchkey Standard");
await see("same circuit the vault chose");
console.log("fast send: browser 1, chain 1, match");

// 6. a waiting send: 0.6 is more than half of today's limit, to an address saved less than 7 days ago
await page.getByRole("dialog").getByRole("button", { name: "Back" }).click();
await page.getByLabel("Amount").fill("0.6");
await see("Waits");
await button(/^Start the .* wait/).click();
await see("Check before you send");
await button(/Why does it wait/).click();
await settled();
assert.equal(await attr("verify-browser", "data-verdict"), "0", "browser: must wait");
assert.equal(await attr("verify-chain", "data-verdict"), "0", "chain: must wait");
assert.equal(await attr("verify-match", "data-match"), "true");
await see("A newly saved address and more than half of today's limit");
console.log("waiting send: browser 0, chain 0, match");

// a dialog is shot on its own, in a window tall enough that nothing inside it scrolls
const shots = async (name, dialog = false) => {
  if (!process.env.SHOTS) return;
  for (const scheme of ["light", "dark"]) for (const width of [390, 1280]) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width, height: dialog ? 3200 : 900 });
    await page.waitForTimeout(400);
    const path = `e2e/verify-${name}-${width}-${scheme}.png`;
    await (dialog ? page.getByRole("dialog").screenshot({ path }) : page.screenshot({ path, fullPage: true }));
  }
  await page.setViewportSize({ width: 1000, height: 1400 });
};
await shots("send-verify", true);

// 7. the Rules tab: switch on "Look-alike" and both answers turn to wait
await page.getByRole("dialog").getByRole("button", { name: "Back" }).click();
await page.getByLabel("Send to").fill(stranger);
await page.waitForFunction(() => !document.querySelector('[data-testid="xray-verdict"]')?.textContent?.includes("Checking"), null, { timeout: T });
await shots("send-xray");
await page.getByRole("tab", { name: /Keys and rules/ }).click();
await see("Check the extra rule yourself");
await settled();
assert.equal(await attr("verify-browser", "data-verdict"), "1");
// watch every render while the fact flips: "They do not match" must never flash while the chain is still answering
await page.evaluate(() => {
  const box = document.querySelector('[data-testid="verify-match"]');
  window.__mismatch = 0;
  new MutationObserver(() => { if (document.querySelector('[data-testid="verify-match"]')?.getAttribute("data-match") === "false") window.__mismatch++; })
    .observe(box.parentElement, { subtree: true, attributes: true, childList: true });
});
await page.getByRole("button", { name: /Look-alike/ }).click();
await page.waitForFunction(() => document.querySelector('[data-testid="verify-chain"]')?.getAttribute("data-verdict") === "0", null, { timeout: T });
assert.equal(await attr("verify-browser", "data-verdict"), "0");
assert.equal(await attr("verify-match", "data-match"), "true");
assert.equal(await page.evaluate(() => window.__mismatch), 0, "no mismatch shown while the chain answered");
await page.getByText("Check the extra rule yourself").scrollIntoViewIfNeeded();
await shots("rules-verify");

console.log("VERIFY E2E OK");
await browser.close();
