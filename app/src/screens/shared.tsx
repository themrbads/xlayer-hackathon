import { useEffect, useMemo, useState } from "react";
import { parseUnits, isAddress as viemIsAddress } from "viem";
import { checkAddress, diffMask, isAddress } from "../lookalike";
import { grouped } from "../ui/format";
import { Banner, Button, Select, TextInput } from "../ui/components";
import { NATIVE, short, wait, when, type TokenMeta } from "../words";
import { erc20 } from "../useVault";
import { useV } from "../ctx";
import type { View } from "../types";

/** The verdict on an address someone is about to use. This is the look-alike guard. */
export function AddressVerdict({ target, known, view, now }: { target: string; known: string[]; view: View; now: number }) {
  if (!target) return null;
  const r = checkAddress(target, known);
  if (r.verdict === "invalid") return <Banner tone="danger" title="That is not a full address">An address starts with 0x and has 40 more characters.</Banner>;
  const rec = view.recipients.find((x) => x.address.toLowerCase() === target.toLowerCase());
  if (r.verdict === "saved") {
    if (rec && rec.activeAt > now) return <Banner tone="wait" title="Saved, but not active yet">It becomes active {when(rec.activeAt)}. Until then a send waits.</Banner>;
    return <Banner tone="safe" title="Known address">It is saved, or money has gone there before.</Banner>;
  }
  if (r.verdict === "lookalike" && r.closest) {
    const mask = diffMask(target, r.closest.address);
    const line = (a: string) => { let i = 0; return grouped(a).map((c, k) => { const s = i; i += 4; return <span key={k} className="lk-cmp-g">{[...c].map((ch, j) => mask[s + j] ? ch : <mark key={j}>{ch}</mark>)}</span>; }); };
    return (
      <Banner tone="danger" title="Careful: this looks like an address you know, but it is different">
        It matches the first {r.closest.start} and last {r.closest.end} characters. Scammers copy the ends so you will not look at the middle.
        <div className="lk-cmp"><span>You entered</span><div>{line(target)}</div><span>You know</span><div>{line(r.closest.address)}</div></div>
      </Banner>
    );
  }
  return <Banner tone="wait" title="New address">Nothing has been sent here before. A send will wait {wait(view.delay)}, and either key can cancel it.</Banner>;
}

export function useToken(pick: string, custom: string) {
  const { view, client } = useV();
  const token = pick === "custom" ? custom : pick;
  const [extra, setExtra] = useState<TokenMeta | undefined>();
  useEffect(() => {
    setExtra(undefined);
    if (pick !== "custom" || !viemIsAddress(custom)) return;
    Promise.all([client.readContract({ address: custom, abi: erc20, functionName: "symbol" }), client.readContract({ address: custom, abi: erc20, functionName: "decimals" })])
      .then(([s, d]: any) => setExtra({ symbol: s, decimals: Number(d) })).catch(() => setExtra(undefined));
  }, [pick, custom, client]);
  return { token, m: (view.tokens[token] ?? extra) as TokenMeta | undefined };
}

export function TokenPick({ id, value, setValue, custom, setCustom }: { id?: string; value: string; setValue: (v: string) => void; custom: string; setCustom: (v: string) => void }) {
  const { view } = useV();
  return (
    <>
      <Select id={id} value={value} onChange={(e) => setValue(e.target.value)}>
        {Object.entries(view.tokens).map(([t, i]) => <option key={t} value={t}>{i.symbol}{t !== NATIVE ? " " + short(t) : ""}</option>)}
        <option value="custom">Another token…</option>
      </Select>
      {value === "custom" && <div style={{ marginTop: 8 }}><TextInput mono placeholder="token address 0x…" value={custom} onChange={(e) => setCustom(e.target.value.trim())} /></div>}
    </>
  );
}

export const parseAmount = (amt: string, m?: TokenMeta): bigint => { try { return amt && m ? parseUnits(amt, m.decimals) : 0n; } catch { return 0n; } };
export const useAmount = (amt: string, m?: TokenMeta) => useMemo(() => parseAmount(amt, m), [amt, m]);
export { isAddress, Button };
