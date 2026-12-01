// The "read from the chain" strip in the Built on X Layer section. It asks the public X Layer
// RPC about the live vault and fills the strip in. If any read fails the strip stays hidden, so the
// page never shows a made-up number. Plain fetch on purpose: the landing page does not load viem.
const strip = document.getElementById("chain");

const REFRESH_MS = 30_000;
const GRACE = 7 * 24 * 3600; // the contract lets a queued send expire this long after its time
const NEXT_ID = "0x46abe73a", GET_ACTION = "0xb6e76873", FROZEN = "0x054f7d9c", DELAY = "0x6a42b8f8";
const word = (n: number | bigint) => BigInt(n).toString(16).padStart(64, "0");

async function run(rpc: string, vault: string) {
  let id = 0;
  const call = async (method: string, params: unknown[]): Promise<any> => {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 8000);
    try {
      const res = await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }), signal: ctl.signal });
      const j = await res.json();
      if (j.error) throw new Error(j.error.message);
      return j.result;
    } finally { clearTimeout(t); }
  };
  const view = (data: string) => call("eth_call", [{ to: vault, data }, "latest"]) as Promise<string>;

  const [head, bal, next, frozen, delay] = await Promise.all([
    call("eth_getBlockByNumber", ["latest", false]), call("eth_getBalance", [vault, "latest"]),
    view(NEXT_ID), view(FROZEN), view(DELAY),
  ]);
  const now = Number(BigInt(head.timestamp));
  const queued = Number(BigInt(next)) - 1; // ids start at 1
  let waiting = 0;
  const ids = Array.from({ length: Math.min(queued, 60) }, (_, i) => queued - i);
  await Promise.all(ids.map(async (n) => {
    const raw = (await view(GET_ACTION + word(n))).slice(2);
    const w = (i: number) => BigInt("0x" + raw.slice(i * 64, i * 64 + 64));
    // word 0 is the offset of the struct; then kind, done, cancelled, held, eta (version 2 of the contract)
    if (w(2) === 0n && w(3) === 0n && now <= Number(w(5)) + GRACE) waiting++;
  }));
  return { block: BigInt(head.number), wei: BigInt(bal), waiting, queued, frozen: BigInt(frozen) !== 0n, delay: Number(BigInt(delay)) };
}

const span = (s: number) => (s % 3600 === 0 ? `${s / 3600} h` : s % 60 === 0 ? `${s / 60} min` : `${s} s`);
const put = (id: string, text: string) => { const el = document.getElementById(id); if (el) el.textContent = text; };

if (strip?.dataset.rpc && strip.dataset.vault) {
  const { rpc, vault } = strip.dataset as { rpc: string; vault: string };
  let shown = false;
  const stamp = () => new Date().toLocaleTimeString([], { hour12: false });
  const load = async () => {
    if (document.hidden) return;
    try {
      const r = await run(rpc, vault);
      put("ch-block", r.block.toLocaleString("en-US"));
      put("ch-bal", (Number(r.wei / 10n ** 15n) / 1000).toLocaleString("en-US", { maximumFractionDigits: 3 }));
      put("ch-wait", String(r.waiting));
      put("ch-queued", String(r.queued));
      put("ch-state", `${r.frozen ? "Frozen" : "Not frozen"}. Waiting time ${span(r.delay)}.`);
      put("ch-when", `Read from X Layer mainnet at ${stamp()}`);
      strip.classList.remove("stale");
      shown = true;
      strip.hidden = false;
    } catch {
      if (shown) { strip.classList.add("stale"); put("ch-when", "Could not refresh, showing the last read"); }
    }
  };
  load();
  window.setInterval(load, REFRESH_MS);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
}
