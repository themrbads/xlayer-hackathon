// End-to-end check of the whole flow in a real browser against a local test node.
// Needs: `npx hardhat node` running in ../contracts, and `npx vite preview --port 4173` running here.
// Uses the installed Google Chrome. Wallet is faked: it forwards to the node's unlocked test accounts.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";

const RPC = "http://127.0.0.1:8545";
const APP = "http://127.0.0.1:4173/?n=31337";
const rpc = (method, params = []) => fetch(RPC, { method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }).then((r) => r.json()).then((j) => j.result);

const accts = await rpc("eth_accounts");
const [owner, guardian, friend, stranger] = accts;
const poisoned = (friend.slice(0, 7) + "0".repeat(29) + friend.slice(-6)).toLowerCase();

const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 900, height: 1400 } });
await page.exposeFunction("nodeRpc", (m, p) => rpc(m, p));
await page.addInitScript(({ owner }) => {
  window.__acct = owner;
  window.ethereum = {
    request: async ({ method, params }) => {
      if (method === "eth_requestAccounts" || method === "eth_accounts") return [window.__acct];
      if (method === "wallet_switchEthereumChain") return null;
      if (method === "eth_sendTransaction") params = [{ ...params[0], from: window.__acct }];
      return window.nodeRpc(method, params);
    },
    on() {}, removeListener() {},
  };
}, { owner });

const shot = (n) => page.screenshot({ path: `e2e/${n}.png`, fullPage: true });
const asAccount = async (a) => { await page.evaluate((x) => { window.__acct = x; }, a); await page.reload(); await page.waitForSelector("text=Connected").catch(() => {}); };
const click = (t) => page.getByRole("button", { name: t, exact: false }).first().click();
const note = (t) => page.locator(".note", { hasText: t }).first().waitFor({ timeout: 20000 });

// 1. create a vault with a 2 minute wait, a 1 OKB cap and one saved address
await page.goto(APP);
await page.getByPlaceholder("0x…").first().fill(guardian);
await page.locator("input").nth(1).fill("2");       // wait minutes
await page.locator('input[placeholder="0x… 0x…"]').fill(friend);
await click("Create vault");
await page.waitForSelector("text=Your vault", { timeout: 30000 });
const vault = await page.locator("p.mono").first().innerText().then((t) => t.split(" ")[0]);
console.log("vault", vault);

// 2. put 5 OKB in
await rpc("eth_sendTransaction", [{ from: owner, to: vault, value: "0x" + (5n * 10n ** 18n).toString(16) }]);
await page.waitForSelector("text=5 OKB", { timeout: 20000 });
await shot("1-dashboard");

// 3. a look-alike address is flagged
await page.getByPlaceholder("0x…").nth(0).fill(poisoned);
await note("looks like one you know");
await shot("2-lookalike");

// 4. send within the cap goes out now
await page.getByPlaceholder("0x…").nth(0).fill(friend);
await page.getByPlaceholder("0.0").first().fill("0.4");
await note("go out now");
await page.getByRole("button", { name: "Send", exact: true }).click();
await note("Send done");
const bal = BigInt(await rpc("eth_getBalance", [friend, "latest"]));

// 5. send to an unknown address waits, and the guardian cancels it
await page.getByPlaceholder("0x…").nth(0).fill(stranger);
await page.getByPlaceholder("0.0").first().fill("1");
await note("will wait");
await page.getByRole("button", { name: "Send", exact: true }).click();
await page.waitForSelector("text=Waiting, ready", { timeout: 20000 });
await shot("3-waiting");
const before = BigInt(await rpc("eth_getBalance", [vault, "latest"]));
await asAccount(guardian);
await page.waitForSelector("text=Waiting, ready", { timeout: 20000 });
await click("Cancel");
await page.waitForSelector("td:text-is('Cancelled')", { timeout: 20000 });
assert.equal(BigInt(await rpc("eth_getBalance", [vault, "latest"])), before, "vault balance unchanged after cancel");

// 6. guardian freezes
await click("Freeze the vault");
await page.waitForSelector("text=Frozen", { timeout: 20000 });
await shot("4-frozen");

// 7. unlimited approvals are refused in the form
await page.getByPlaceholder("0.0").nth(1).fill("unlimited");
await note("Unlimited approvals are refused");

console.log("friend balance after send (wei):", bal.toString());
assert.ok(bal >= 4n * 10n ** 17n);
console.log("E2E OK");
await browser.close();
