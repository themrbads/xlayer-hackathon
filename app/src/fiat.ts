// An approximate US dollar value for OKB, from CoinGecko's public price (no key, allows browser calls).
// Only on X Layer mainnet: test-network coins have no value and must never look like they do.
// Kept for 5 minutes; if the price cannot be read, the dollar figure simply does not show.
import { useEffect, useState } from "react";

const URL = "https://api.coingecko.com/api/v3/simple/price?ids=okb&vs_currencies=usd";
const KEY = "lk-okb-usd";
const TTL = 5 * 60 * 1000;

let mem: { usd: number; at: number } | null = null;
let inflight: Promise<number | null> | null = null;

function cached(): number | null {
  if (mem && Date.now() - mem.at < TTL) return mem.usd;
  try {
    const c = JSON.parse(localStorage.getItem(KEY) || "null");
    if (c && typeof c.usd === "number" && Date.now() - c.at < TTL) { mem = c; return c.usd; }
  } catch { /* private mode */ }
  return null;
}

export function okbPrice(): Promise<number | null> {
  const c = cached();
  if (c !== null) return Promise.resolve(c);
  inflight ??= fetch(URL, { headers: { accept: "application/json" } })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => {
      const usd = Number(j?.okb?.usd);
      if (!Number.isFinite(usd) || usd <= 0) return null;
      mem = { usd, at: Date.now() };
      try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch { /* private mode */ }
      return usd;
    })
    .catch(() => null)
    .finally(() => { inflight = null; });
  return inflight;
}

/** The OKB price in dollars on mainnet, null while loading, on failure, or on a test network. */
export function useOkbPrice(live: boolean): number | null {
  const [p, setP] = useState<number | null>(() => (live ? cached() : null));
  useEffect(() => {
    if (!live) { setP(null); return; }
    let on = true;
    const load = () => okbPrice().then((v) => on && setP(v));
    load();
    const t = setInterval(load, TTL);
    return () => { on = false; clearInterval(t); };
  }, [live]);
  return p;
}

/** "≈ $1,234.56", or "< $0.01" for dust. */
export function usd(amount: number, price: number): string {
  const v = amount * price;
  if (v > 0 && v < 0.01) return "< $0.01";
  return "≈ $" + v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
