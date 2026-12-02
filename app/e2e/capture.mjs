// Records short video clips of the app for the demo video, on a local test node. Nothing here touches a real chain.
//
// Needs, each in its own terminal:
//   cd contracts && npx hardhat node --port 8549
//   cd app && npx vite build && npx vite preview --host 127.0.0.1 --port 4177
// Then:
//   cd app && node e2e/capture.mjs
//
// Uses the installed Google Chrome (never downloads a browser). The wallet is faked the same way as smoke.mjs:
// it forwards to the node's unlocked test accounts. Switching between the owner and the guardian goes through the
// wallet's "accountsChanged" event, as in a real wallet, so the clips never show a page reload (a white flash). Clips land in e2e/videos/ (git-ignored), one per scene
// (.webm with Playwright's recorder, .mp4 with the screencast fallback, see below):
//   01-create-vault, 02-fast-send, 03-waiting-send, 04-guardian-cancel (phone size),
//   05-lookalike-held-released, 06-freeze
// RPC, APP and OUT can be changed with environment variables. SLOW sets the pause between actions (ms).
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { mkdirSync, renameSync, rmSync, existsSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const RPC = process.env.RPC || "http://127.0.0.1:8549";
const APP = process.env.APP || "http://127.0.0.1:4177/app/?n=31337";
const OUT = process.env.OUT || "e2e/videos";
const SLOW = Number(process.env.SLOW || 120);
const T = 30000;
const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 390, height: 844 };

const rpc = (method, params = []) => fetch(RPC, { method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }).then((r) => r.json()).then((j) => {
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result;
});

const accts = await rpc("eth_accounts").catch(() => null);
if (!accts) { console.error(`No test node at ${RPC}. Start one: cd contracts && npx hardhat node --port 8549`); process.exit(1); }
const [owner, guardian, friend, stranger] = accts;
// same first 4 and last 4 hex characters as the friend's address, different middle: address poisoning
const poisoned = ("0x" + friend.slice(2, 6) + "0".repeat(32) + friend.slice(-4)).toLowerCase();

mkdirSync(OUT, { recursive: true });
const raw = join(OUT, ".raw");
rmSync(raw, { recursive: true, force: true });

const browser = await chromium.launch({ channel: "chrome", headless: true, slowMo: SLOW });
let vault = "";
let fromBlock = "0";
const vaultUrl = (extra = "") => {
  const u = new URL(APP);
  u.searchParams.set("v", vault);
  u.searchParams.set("b", fromBlock);
  for (const [k, v] of new URLSearchParams(extra)) u.searchParams.set(k, v);
  return u.toString();
};

// Two ways to record. "playwright" is recordVideo, which needs Playwright's own ffmpeg build
// (`npx playwright install ffmpeg`, a download). If that is missing we fall back to "screencast": Chrome sends
// a frame each time the screen changes, and the ffmpeg already on the machine turns the frames into an .mp4.
let mode = process.env.CAPTURE_MODE || "auto";

/** Chrome screencast: collects JPEG frames with their times, then encodes them at 25 fps with the system ffmpeg. */
async function startScreencast(ctx, page, dir) {
  mkdirSync(dir, { recursive: true });
  const cdp = await ctx.newCDPSession(page);
  const frames = [];
  let stopped = false;
  cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    if (stopped) return; // a late frame can arrive after stop, when the folder may be gone
    const f = join(dir, `f${String(frames.length).padStart(5, "0")}.jpg`);
    writeFileSync(f, Buffer.from(data, "base64"));
    frames.push({ f, t: metadata.timestamp ?? Date.now() / 1000 });
    cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  });
  const vp = page.viewportSize();
  const W = vp.width - (vp.width % 2), H = vp.height - (vp.height % 2); // frames can come in smaller (blank page, mobile bars): pad every frame to the window size
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 90, maxWidth: vp.width, maxHeight: vp.height });
  return async (file) => {
    stopped = true;
    await cdp.send("Page.stopScreencast").catch(() => {});
    const end = Date.now() / 1000;
    if (!frames.length) throw new Error("no frames were recorded");
    const list = ["ffconcat version 1.0"];
    frames.forEach((fr, i) => {
      const next = i + 1 < frames.length ? frames[i + 1].t : end;
      list.push(`file '${fr.f.split("/").pop()}'`, `duration ${Math.max(0.04, next - fr.t).toFixed(3)}`);
    });
    list.push(`file '${frames.at(-1).f.split("/").pop()}'`);
    writeFileSync(join(dir, "list.ffconcat"), list.join("\n") + "\n");
    const r = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", join(dir, "list.ffconcat"),
      "-vf", `fps=25,scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:0:color=white,format=yuv420p`, "-c:v", "libx264", "-crf", "18", "-movflags", "+faststart", file]);
    if (r.error || r.status !== 0) {
      console.warn(`  ffmpeg could not encode ${file} (${r.error?.message || r.stderr}). The frames stay in ${dir}.`);
      return false;
    }
    rmSync(dir, { recursive: true, force: true });
    return true;
  };
}

/** Runs one scene in a fresh recorded browser window and saves the clip as OUT/<name>.webm (or .mp4). */
async function scene(name, opts = {}, fn) {
  if (mode === "auto") {
    // try recordVideo once; if Playwright's ffmpeg is missing, use the screencast for every scene
    let probe;
    try { probe = await browser.newContext({ recordVideo: { dir: raw } }); await probe.newPage(); mode = "playwright"; } catch (e) {
      if (!/ffmpeg/i.test(e.message)) throw e;
      mode = "screencast";
      console.log("Playwright's ffmpeg is not installed: recording with Chrome's screencast and the system ffmpeg instead.");
    } finally { await probe?.close().catch(() => {}); rmSync(raw, { recursive: true, force: true }); }
  }
  return mode === "playwright" ? sceneRun(name, opts, fn, true) : sceneRun(name, opts, fn, false);
}

async function sceneRun(name, { as = owner, size = DESKTOP, mobile = false } = {}, fn, pwVideo) {
  const ctx = await browser.newContext({ viewport: size, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1,
    ...(pwVideo ? { recordVideo: { dir: raw, size } } : {}) });
  // the app always talks to :8545 on the local chain; send that to our node
  await ctx.route("http://127.0.0.1:8545/**", (r) => r.continue({ url: RPC }));
  await ctx.exposeFunction("nodeRpc", (m, p) => rpc(m, p));
  await ctx.addInitScript(({ as }) => {
    window.__acct = sessionStorage.getItem("acct") || as;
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
  }, { as });
  const page = await ctx.newPage();
  const video = pwVideo ? page.video() : null;
  const stop = pwVideo ? null : await startScreencast(ctx, page, join(raw, name));
  const started = Date.now();
  const file = join(OUT, `${name}.${pwVideo ? "webm" : "mp4"}`);
  let saved = true;
  try {
    await fn(page);
    await page.waitForTimeout(1500); // a beat at the end so the clip does not cut on the click
    if (stop) saved = await stop(file);
  } catch (e) {
    if (stop) await stop(file).catch(() => {}); // keep what was recorded, it helps to see where it stopped
    await page.screenshot({ path: join(OUT, `${name}-fail.png`), fullPage: true }).catch(() => {});
    throw new Error(`${name}: ${e.message}`);
  } finally {
    await ctx.close();
  }
  if (video) renameSync(await video.path(), file);
  if (saved) console.log(`${file}  (${((Date.now() - started) / 1000).toFixed(1)} s)`);
}

const see = (page, t) => page.getByText(t, { exact: false }).first().waitFor({ timeout: T });
const button = (page, t) => page.getByRole("button", { name: t });
const tab = (page, t) => page.getByRole("tab", { name: t }).click();
const pause = (page, ms) => page.waitForTimeout(ms);
// the held card is an alert that names the look-alike; plain text search would also find the help list
const seeHeld = (page) => page.getByRole("alert").filter({ hasText: "Look-alike address" }).first().waitFor({ timeout: T });
// the wallet switches account and tells the page; the page follows without reloading
const asAccount = async (page, a) => {
  await page.evaluate((x) => window.__switchAccount(x), a);
  if (a.toLowerCase() === guardian.toLowerCase()) await see(page, "You are the guardian");
  else await page.locator(".lk-role-guard").waitFor({ state: "detached", timeout: T });
};
// the page reads the vault again when its tab gets focus (as when you come back from the wallet app), no reload needed
const refresh = (page) => page.evaluate(() => window.dispatchEvent(new Event("focus")));
const balance = async (a) => BigInt(await rpc("eth_getBalance", [a, "latest"]));

// 1. create a vault: 2 minute wait, 1 OKB daily limit, one saved address (the friend)
await scene("01-create-vault", {}, async (page) => {
  await page.goto(APP);
  await pause(page, 800);
  await page.getByLabel("Guardian wallet address").fill(guardian);
  await page.getByLabel("Yes, this is the address in my wallet").check();
  await button(page, "Next: rules").click();
  await page.getByText("2 min", { exact: true }).click();
  await page.getByLabel("Daily limit for the fast lane").fill("1");
  await page.getByLabel("Saved addresses to start with").fill(friend);
  await button(page, "Next: review").click();
  await pause(page, 1200);
  await button(page, "Create the vault").click();
  await see(page, "Protected");
  const u = new URL(page.url());
  vault = u.searchParams.get("v") || "";
  fromBlock = u.searchParams.get("b") || "0";
  assert.ok(vault, "the address bar holds the new vault");
  // put 5 test OKB in, so the next scenes have something to protect
  await rpc("eth_sendTransaction", [{ from: owner, to: vault, value: "0x" + (5n * 10n ** 18n).toString(16) }]);
  await refresh(page);
  await page.waitForFunction(() => /^5\b/.test(document.querySelector(".lk-bal-amt > b")?.textContent?.trim() ?? ""), null, { timeout: T });
  await pause(page, 1500);
});
console.log("vault", vault);

// 2. a send to a saved address inside the daily limit goes out at once
await scene("02-fast-send", {}, async (page) => {
  await page.goto(vaultUrl("tab=send"));
  await see(page, "Send money out");
  const before = await balance(friend);
  await page.getByLabel("Send to").fill(friend);
  await page.getByLabel("Amount").fill("0.4");
  await see(page, "Goes right away");
  await pause(page, 800);
  await button(page, /^Send 0.4 OKB now/).click();
  await see(page, "Check before you send");
  await pause(page, 800);
  await button(page, "Send now").click();
  await see(page, "Send done");
  assert.equal(await balance(friend) - before, 4n * 10n ** 17n, "the friend got 0.4 OKB");
});

// 3. a send to a new address waits; the overview shows the countdown
await scene("03-waiting-send", {}, async (page) => {
  await page.goto(vaultUrl("tab=send"));
  await see(page, "Send money out");
  await page.getByLabel("Send to").fill(stranger);
  await page.getByLabel("Amount").fill("1");
  await see(page, "This will wait");
  await pause(page, 800);
  await button(page, /^Start the .* wait/).click();
  await see(page, "Check before you send");
  await button(page, "Start the wait").click();
  await page.getByText("Check before you send").waitFor({ state: "hidden", timeout: T });
  await tab(page, /^Overview/);
  await see(page, "Held by the latch");
  await pause(page, 5000); // let the countdown tick on camera
});

// 4. the guardian, on a phone-sized screen, stops that send; the money stays
await scene("04-guardian-cancel", { as: guardian, size: PHONE, mobile: true }, async (page) => {
  const before = await balance(vault);
  await page.goto(vaultUrl());
  await see(page, "Held by the latch");
  await pause(page, 1500);
  await button(page, "Stop this send").first().click();
  await pause(page, 600);
  await page.getByRole("dialog").getByRole("button", { name: "Stop this send" }).click();
  await see(page, "Cancel done");
  assert.equal(await balance(vault), before, "the vault balance did not change");
});

// 5. the owner pastes a look-alike of the friend's address: the app warns, the vault holds the send
//    for the guardian. The guardian checks and releases it; after the wait it can run.
await scene("05-lookalike-held-released", {}, async (page) => {
  await page.goto(vaultUrl());
  await see(page, "Money in the vault");
  await tab(page, /^Send/);
  await see(page, "Send money out");
  await page.getByLabel("Send to").fill(poisoned);
  await see(page, "looks like an address you know");
  await pause(page, 2000);
  await page.getByLabel("Amount").fill("0.1");
  await button(page, /^Start the .* wait/).click();
  await see(page, "Check before you send");
  await button(page, "Start the wait").click();
  await page.getByText("Check before you send").waitFor({ state: "hidden", timeout: T });
  await tab(page, /^Overview/);
  await seeHeld(page);
  await see(page, "only the guardian can release it");
  await pause(page, 2500);
  // the wait passing is not enough: move the test chain 3 minutes on and show it still waits for the guardian
  await rpc("evm_increaseTime", [180]);
  await rpc("evm_mine");
  await refresh(page);
  await page.locator(".lk-ring.ready").first().waitFor({ timeout: T }); // the wait is over on the ring...
  await seeHeld(page); // ...and it still waits for the guardian
  await pause(page, 1500);
  await asAccount(page, guardian);
  await seeHeld(page);
  await pause(page, 1500);
  await button(page, /release it/).first().click();
  await see(page, "Release done");
  await pause(page, 1500);
  // anyone may run it now; the owner's screen has the button
  await asAccount(page, owner);
  const before = await balance(poisoned);
  await button(page, "Run it now").first().click();
  await see(page, "Run done");
  assert.equal(await balance(poisoned) - before, 10n ** 17n, "after the release the send ran");
});

// 6. the guardian freezes the vault in one step
await scene("06-freeze", { as: guardian }, async (page) => {
  await page.goto(vaultUrl());
  await see(page, "Money in the vault");
  await pause(page, 1000);
  await button(page, "Freeze everything").first().click();
  await pause(page, 600);
  await page.getByRole("dialog").getByRole("button", { name: "Freeze everything" }).click();
  await page.getByRole("heading", { name: "Frozen" }).waitFor({ timeout: T });
  await pause(page, 1500);
});

await browser.close();
if (existsSync(raw)) rmSync(raw, { recursive: true, force: true });
console.log(`CAPTURE OK: clips in ${OUT}/`);
