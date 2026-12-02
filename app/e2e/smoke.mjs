// End-to-end check of the whole flow in a real browser against a local test node.
// Needs: a Hardhat node on :8545 (see ../contracts), and `npx vite preview --host 127.0.0.1 --port 4173` running here.
// Uses the installed Google Chrome. Wallet is faked: it forwards to the node's unlocked test accounts.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";

// The app always talks to :8545. RPC and APP can point elsewhere (a worktree uses its own ports), the page is redirected.
const RPC = process.env.RPC || "http://127.0.0.1:8545";
const APP = process.env.APP || "http://127.0.0.1:4173/app/?n=31337";
const rpc = (method, params = []) => fetch(RPC, { method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }).then((r) => r.json()).then((j) => j.result);

const accts = await rpc("eth_accounts");
const [owner, guardian, friend, stranger] = accts;
const poisoned = (friend.slice(0, 7) + "0".repeat(29) + friend.slice(-6)).toLowerCase();

const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1000, height: 1400 } });
await page.route("http://127.0.0.1:8545/**", (r) => r.continue({ url: RPC }));
await page.exposeFunction("nodeRpc", (m, p) => rpc(m, p));
await page.addInitScript(({ owner }) => {
  window.__acct = sessionStorage.getItem("acct") || owner; // survives a reload
  const listeners = {};
  window.ethereum = {
    request: async ({ method, params }) => {
      if (method === "eth_requestAccounts" || method === "eth_accounts") return [window.__acct];
      if (method === "wallet_switchEthereumChain") return null;
      if (method === "eth_sendTransaction") params = [{ ...params[0], from: window.__acct }];
      return window.nodeRpc(method, params);
    },
    on(event, fn) { (listeners[event] ||= new Set()).add(fn); },
    removeListener(event, fn) { listeners[event]?.delete(fn); },
  };
  // switch accounts the way a real wallet does: it tells the page with "accountsChanged", no reload
  window.__switchAccount = (a) => { window.__acct = a; sessionStorage.setItem("acct", a); listeners.accountsChanged?.forEach((fn) => fn([a])); };
  // the same fake also announces itself the modern way (EIP-6963), as two wallets, so the picker has a choice
  const icon = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8" fill="#888"/></svg>');
  const wallets = [
    { uuid: "test-1", name: "Test Wallet", icon, rdns: "test.wallet" },
    { uuid: "test-2", name: "OKX Wallet (test)", icon, rdns: "com.okex.wallet" },
  ];
  const announce = () => wallets.forEach((info) => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info, provider: window.ethereum }) })));
  window.addEventListener("eip6963:requestProvider", announce);
  announce();
}, { owner });

const shot = (n) => page.screenshot({ path: `e2e/${n}.png`, fullPage: true });
const T = 30000;
process.on("uncaughtException", async (e) => { await page.screenshot({ path: "e2e/fail.png", fullPage: true }).catch(() => {}); console.error(e.message); process.exit(1); });
const see = (t) => page.getByText(t, { exact: false }).first().waitFor({ timeout: T });
const button = (t) => page.getByRole("button", { name: t });
const tab = (t) => page.getByRole("tab", { name: t }).click();
// the wallet switches account and tells the page ("accountsChanged"); the page follows without a reload
const asAccount = async (a) => {
  await page.evaluate((x) => window.__switchAccount(x), a);
  if (a.toLowerCase() === guardian.toLowerCase()) await see("You are the guardian");
  else await page.locator(".lk-role-guard").waitFor({ state: "detached", timeout: T });
};

// 1. create a vault with a 2 minute wait, a 1 OKB cap and one saved address
await page.goto(APP);
await page.getByLabel("Guardian wallet address").fill(guardian);
await page.getByLabel("Yes, this is the address in my wallet").check();
await button("Next: rules").click();
await page.getByText("2 min", { exact: true }).click();
await page.getByLabel("Daily limit for the fast lane").fill("1");
await page.getByLabel("Saved addresses to start with").fill(friend);
await button("Next: review").click();
await shot("1-review");
await button("Create the vault").click();
await see("Protected");
const vault = new URL(page.url()).searchParams.get("v");
assert.ok(vault, "the address holds the new vault");
console.log("vault", vault);
await shot("2-home");

// 2. put 5 OKB in
await rpc("eth_sendTransaction", [{ from: owner, to: vault, value: "0x" + (5n * 10n ** 18n).toString(16) }]);
await page.reload();
await see("Money in the vault");

// 3. a look-alike address is flagged
await tab(/^Send/);
await page.getByLabel("Send to").fill(poisoned);
await see("looks like an address you know");
await shot("3-lookalike");

// 4. send within the cap goes out now
await page.getByLabel("Send to").fill(friend);
await page.getByLabel("Amount").fill("0.4");
await see("Goes right away");
await button(/^Send 0.4 OKB now/).click();
await see("Check before you send");
await button("Send now").click();
await see("Send done");
await see("Confirmed"); // the transaction toast ends on Confirmed
const sent = BigInt(await rpc("eth_getBalance", [friend, "latest"]));
await page.getByText("Check before you send").waitFor({ state: "hidden", timeout: T });
await button("Send another").click();
assert.ok(sent >= 4n * 10n ** 17n, "friend received 0.4 OKB");

// 5. send to an unknown address waits, and the guardian cancels it
await page.getByLabel("Send to").fill(stranger);
await page.getByLabel("Amount").fill("1");
await see("This will wait").catch(async (e) => { await shot("fail"); throw e; });
await button(/^Start the .* wait/).click();
await see("Check before you send");
await button("Start the wait").click();
await page.getByText("Check before you send").waitFor({ state: "hidden", timeout: T });
await tab(/^Overview/);
await see("Held by the latch");
await shot("4-waiting");
const before = BigInt(await rpc("eth_getBalance", [vault, "latest"]));
await asAccount(guardian);
await see("Held by the latch");
await button("Stop this send").first().click();
await page.getByRole("dialog").getByRole("button", { name: "Stop this send" }).click();
await see("Cancel done");
assert.equal(BigInt(await rpc("eth_getBalance", [vault, "latest"])), before, "vault balance unchanged after cancel");

// 5b. the owner sends to a look-alike anyway (as if poisoned): the vault holds it for the guardian to check
const holdData = "0x0779afe6" + [ "0".repeat(64), poisoned.slice(2).padStart(64, "0"), (10n ** 17n).toString(16).padStart(64, "0") ].join("");
await rpc("eth_sendTransaction", [{ from: owner, to: vault, data: holdData }]); // send(address(0), poisoned, 0.1 OKB)
await page.reload();
await see("Look-alike address");
await see("only the guardian can release it");
await shot("4b-held");
await button(/release it/).first().click();
await see("Release done");

// 6. guardian freezes
await button("Freeze everything").click();
await page.getByRole("dialog").getByRole("button", { name: "Freeze everything" }).click();
await page.getByRole("heading", { name: "Frozen" }).waitFor({ timeout: T });
await shot("5-frozen");

// 7. unlimited approvals are refused in the form
await asAccount(owner);
await tab(/^Approvals/);
await page.getByLabel("Most it can spend").fill("unlimited");
await see("Unlimited is refused");

// 8. wallet picker: the account menu offers Switch wallet and Disconnect; the picker lists OKX first
await page.getByRole("button", { name: /Open account menu/ }).click();
await page.getByRole("menuitem", { name: "Disconnect" }).click();
await see("Disconnected");
await page.getByRole("button", { name: "Connect wallet" }).first().click();
const picker = page.getByRole("dialog", { name: "Connect a wallet" });
await picker.waitFor({ timeout: T });
const names = await picker.locator(".lk-wp-name").allTextContents();
assert.deepEqual(names, ["OKX Wallet (test)", "Test Wallet"], "OKX Wallet is listed first");
await shot("6-picker");
await picker.getByRole("button", { name: /Test Wallet/ }).click();
await page.getByRole("button", { name: /Open account menu/ }).waitFor({ timeout: T });
await page.reload();
await page.getByRole("button", { name: /Open account menu/ }).waitFor({ timeout: T }); // remembered after a reload

console.log("E2E OK");
await browser.close();
