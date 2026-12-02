// Live reads of our mainnet vault for the landing page: the dark "live vault" card in the hero and the
// "read from the chain" strip in the Built on X Layer section. Both are filled from one read of the public
// X Layer RPC. If any read fails, nothing made up is shown: the strip stays hidden and the hero card turns
// into a plain "View the live vault" link. Plain fetch on purpose: the landing page does not load viem.
const strip = document.getElementById("chain");
const card = document.getElementById("live");

const REFRESH_MS = 30_000;
const GRACE = 7 * 24 * 3600; // the contract lets a queued send expire this long after its time
const NEXT_ID = "0x46abe73a", GET_ACTION = "0xb6e76873", FROZEN = "0x054f7d9c", DELAY = "0x6a42b8f8";
const REMAINING = "0xec52e060", CAP = "0x3e3e7973", PROCESSOR = "0x5822dcc3", CIRCUIT = "0x8cb28c1e";
const word = (n: number | bigint) => BigInt(n).toString(16).padStart(64, "0");
const NATIVE = word(0); // remainingToday(address(0)) and dailyCap(address(0)): the OKB fast lane

// Names of our own policy circuits, from the mainnet deploy record (empty when the build has none).
type Deploy = { processor?: string; standard?: { id: number; name: string; gates: number }; strict?: { id: number; name: string; gates: number } };
const record = Object.values(import.meta.glob<Deploy>("../../contracts/deployments/xlayer.json", { eager: true, import: "default" }))[0];

export interface LiveRead {
  block: bigint; wei: bigint; waiting: number; queued: number; frozen: boolean; delay: number;
  remaining: bigint; cap: bigint; processor: string; circuit: number;
}

async function run(rpc: string, vault: string): Promise<LiveRead> {
  let id = 0;
  const call = async (method: string, params: unknown[]): Promise<any> => {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 8000);
    try {
      const res = await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }), signal: ctl.signal });
      const j = await res.json();
      if (j.error) throw new Error(j.error.message);
      if (j.result == null) throw new Error("empty answer");
      return j.result;
    } finally { clearTimeout(t); }
  };
  const view = (data: string) => call("eth_call", [{ to: vault, data }, "latest"]) as Promise<string>;

  const [head, bal, next, frozen, delay, remaining, cap, processor, circuit] = await Promise.all([
    call("eth_getBlockByNumber", ["latest", false]), call("eth_getBalance", [vault, "latest"]),
    view(NEXT_ID), view(FROZEN), view(DELAY), view(REMAINING + NATIVE), view(CAP + NATIVE), view(PROCESSOR), view(CIRCUIT),
  ]);
  const now = Number(BigInt(head.timestamp));
  const queued = Number(BigInt(next)) - 1; // ids start at 1
  let waiting = 0;
  const ids = Array.from({ length: Math.max(0, Math.min(queued, 60)) }, (_, i) => queued - i);
  await Promise.all(ids.map(async (n) => {
    const raw = (await view(GET_ACTION + word(n))).slice(2);
    const w = (i: number) => BigInt("0x" + raw.slice(i * 64, i * 64 + 64));
    // word 0 is the offset of the struct; then kind, done, cancelled, held, eta (version 2 of the contract)
    if (w(2) === 0n && w(3) === 0n && now <= Number(w(5)) + GRACE) waiting++;
  }));
  return {
    block: BigInt(head.number), wei: BigInt(bal), waiting, queued, frozen: BigInt(frozen) !== 0n, delay: Number(BigInt(delay)),
    remaining: BigInt(remaining), cap: BigInt(cap), processor: "0x" + processor.slice(-40), circuit: Number(BigInt(circuit)),
  };
}

const span = (s: number) => (s % 3600 === 0 ? `${s / 3600} h` : s % 60 === 0 ? `${s / 60} min` : `${s} s`);
const put = (id: string, text: string) => { const el = document.getElementById(id); if (el) el.textContent = text; };
/** OKB from wei, with up to `digits` decimals (the vault holds small amounts, so 4 by default). */
const okb = (wei: bigint, digits = 4) => (Number(wei) / 1e18).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: digits });
const stamp = () => new Date().toLocaleTimeString([], { hour12: false });

function fillStrip(r: LiveRead) {
  if (!strip) return;
  put("ch-block", r.block.toLocaleString("en-US"));
  put("ch-bal", (Number(r.wei / 10n ** 15n) / 1000).toLocaleString("en-US", { maximumFractionDigits: 3 }));
  put("ch-wait", String(r.waiting));
  put("ch-queued", String(r.queued));
  put("ch-state", `${r.frozen ? "Frozen" : "Not frozen"}. Waiting time ${span(r.delay)}.`);
  put("ch-when", `Read from X Layer mainnet at ${stamp()}`);
  strip.classList.remove("stale");
  strip.hidden = false;
}

function fillCard(r: LiveRead) {
  if (!card) return;
  put("lv-bal", okb(r.wei));
  put("lv-lane", r.cap > 0n ? `${okb(r.remaining)} / ${okb(r.cap)} OKB` : "No fast lane");
  document.getElementById("lv-meter")?.style.setProperty("--p", String(r.cap > 0n ? Math.min(1, Number(r.remaining) / Number(r.cap)) : 0));
  put("lv-wait", String(r.waiting));
  put("lv-state", r.frozen ? "Frozen" : "Not frozen");
  document.getElementById("lv-state")?.classList.toggle("frozen", r.frozen);
  put("lv-delay", span(r.delay));
  const pol = document.getElementById("lv-pol") as HTMLAnchorElement | null;
  if (pol) {
    const zero = /^0x0{40}$/.test(r.processor);
    const ours = !!record?.processor && record.processor.toLowerCase() === r.processor.toLowerCase();
    const c = ours ? [record?.standard, record?.strict].find((x) => x?.id === r.circuit) : undefined;
    pol.href = `https://www.oklink.com/x-layer/evm/address/${r.processor}`;
    pol.firstChild!.textContent = zero ? "none, the vault's own checks only " : `TapeOut circuit #${r.circuit}${c ? ` · ${c.name} · ${c.gates} NAND` : ""} `;
  }
  put("lv-when", `Read from X Layer mainnet at ${stamp()}`);
  card.dataset.state = "ok";
}

const src = (card?.dataset.rpc && card.dataset.vault ? card : strip)?.dataset;
if (src?.rpc && src.vault) {
  const { rpc, vault } = src as { rpc: string; vault: string };
  let shown = false;
  if (card) { card.dataset.state = "loading"; card.setAttribute("aria-busy", "true"); }
  const load = async () => {
    if (document.hidden) return;
    try {
      const r = await run(rpc, vault);
      fillStrip(r);
      fillCard(r);
      card?.removeAttribute("aria-busy");
      card?.classList.remove("stale");
      shown = true;
    } catch {
      card?.removeAttribute("aria-busy");
      if (shown) {
        strip?.classList.add("stale"); put("ch-when", "Could not refresh, showing the last read");
        card?.classList.add("stale"); put("lv-when", "Could not refresh, showing the last read");
      } else if (card) card.dataset.state = "fail";
    }
  };
  load();
  window.setInterval(load, REFRESH_MS);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
}
