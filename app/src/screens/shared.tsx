import { toHexAddress } from "../lookalike";
import { useEffect, useMemo, useState } from "react";
import { parseUnits, isAddress as viemIsAddress } from "viem";
import type { ReactNode } from "react";
import { checkAddress, diffMask, isAddress } from "../lookalike";
import { Button, GroupedAddress, Live, Select, TextInput } from "../ui/components";
import { Icon, type IconName } from "../ui/icons";
import { NATIVE, short, wait, type TokenMeta } from "../words";
import "./send.css";
import { erc20 } from "../useVault";
import { useV } from "../ctx";
import type { View } from "../types";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** "2 minutes" -> "2 minute", so it can sit before "wait": "Start the 2 minute wait". */
export const waitAdj = (seconds: number) => wait(seconds).replace(/s$/, "");

/** Time left as a short countdown: "23h 40m", "12m 05s", "40s". */
export function countdown(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  if (s >= 86400) { const d = Math.floor(s / 86400), hh = Math.floor((s % 86400) / 3600); return `${d}d ${hh}h`; }
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  if (m > 0) return `${m}m ${String(x).padStart(2, "0")}s`;
  return `${x}s`;
}

type Use = "send" | "save" | "other";

/** Four answers to "is this the right address": saved, looks like one you know, new, could not check.
 *  `use` says what the address is for, so the words about waiting stay true. `loading` is for vault data still arriving. */
export function AddressVerdict({ target, known, view, now, use = "other", loading }: { target: string; known: string[]; view: View; now: number; use?: Use; loading?: boolean }) {
  const { names } = useV();
  if (!target) return null;
  const r = checkAddress(target, known);
  if (r.verdict === "invalid") return <Verdict tone="danger" mark="!" title="That is not a full address">An address starts with 0x and has 40 more characters.</Verdict>;
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const saved = (a: string) => view.recipients.find((x) => same(x.address, a));
  const nameOf = (a: string) => names.get(a);

  if (r.verdict === "saved") {
    const rec = saved(target), nm = nameOf(target);
    if (rec && rec.activeAt > now) {
      return (
        <Verdict tone="wait" mark="clock" title={`${nm ?? "This address"} is saved, but still getting ready`}>
          Ready in <Live>{(n) => countdown(rec.activeAt - n)}</Live>. Until then a send to it waits {wait(view.delay)}.
        </Verdict>
      );
    }
    if (rec) {
      return (
        <Verdict tone="safe" mark="check" title={nm ? `${nm}. A saved address.` : "A saved address"}>
          {use === "save" ? "It is already saved." : "Sends here can go right away when they fit today's limit and the rules. See below for this one."}
        </Verdict>
      );
    }
    return (
      <Verdict tone="neutral" mark="info" title={nm ? `${nm}. You sent money here before.` : "You sent money here before"}>
        {use === "send" ? `It is not saved, so a send still waits ${wait(view.delay)}.` : "It is not saved."}
      </Verdict>
    );
  }

  if (r.verdict === "lookalike" && r.closest) {
    const near = r.closest.address, nm = nameOf(near), isSaved = !!saved(near);
    const mask = diffMask(target, near);
    const kind = isSaved ? "a saved address" : "an address you sent to before";
    return (
      <Verdict tone="danger" mark="!" title="Careful: this looks like an address you know, but it is different">
        <p>It looks like {nm && <b>{nm}</b>}{nm ? ", " : ""}{kind}. It matches the first {r.closest.start} and last {r.closest.end} characters.
        Scammers copy the ends so you will not look at the middle. Do not go on until you have compared them.</p>
        <div className="lk-vd-cmp">
          <div><span className="lk-vd-who">You entered</span><GroupedAddress address={target.toLowerCase()} mark={mask} /></div>
          <div><span className="lk-vd-who">{nm ?? "You know"}</span><GroupedAddress address={near.toLowerCase()} mark={mask} /></div>
        </div>
        <p className="lk-vd-key"><mark>highlighted</mark> and underlined = different</p>
      </Verdict>
    );
  }

  const cannot = loading || known.length === 0;
  if (cannot) {
    return (
      <Verdict tone="neutral" mark="?" title="We could not check this one">
        {loading
          ? "The vault is still loading, so we could not compare this with the addresses you know. Wait a moment, or compare it with a second source first."
          : "You have no saved addresses yet, and nothing has been sent out, so there is nothing to compare this with. Compare it with a second source before you go on."}
        {use === "send" && ` A send to it waits ${wait(view.delay)}.`}
      </Verdict>
    );
  }

  const passed = `Checked against ${plural(known.length, "address", "addresses")} you know. No look-alike found.`;
  const body = use === "send"
    ? `Not in your saved list, and that is fine. A send to it waits ${wait(view.delay)}, and either key can cancel it. Check it with the person another way.`
    : use === "save"
      ? `It will wait ${wait(view.delay)} before it works as the fast lane. Check it with the person another way.`
      : "Nothing has been sent here before. Check it with the person another way.";
  return <Verdict tone="wait" mark="info" title="A new address">{body}<span className="lk-vd-pass"><Icon name="check" size={14} /> {passed}</span></Verdict>;
}

function Verdict({ tone, mark, title, children }: { tone: "safe" | "wait" | "danger" | "neutral"; mark: string; title: string; children?: ReactNode }) {
  const icon = mark in iconMark ? <Icon name={iconMark[mark]} size={16} /> : mark;
  return (
    <div className={`lk-vd lk-vd-${tone}`} role={tone === "danger" ? "alert" : "status"}>
      <span className="lk-vd-ic" aria-hidden>{icon}</span>
      <div className="lk-vd-tx"><b>{title}</b>{children && <div className="lk-vd-body">{children}</div>}</div>
    </div>
  );
}
const iconMark: Record<string, IconName> = { clock: "clock", check: "check", info: "info" };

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
      {value === "custom" && <div style={{ marginTop: 8 }}><TextInput mono placeholder="token address 0x…" value={custom} onChange={(e) => setCustom(toHexAddress(e.target.value))} /></div>}
    </>
  );
}

export const parseAmount = (amt: string, m?: TokenMeta): bigint => { try { return amt && m ? parseUnits(amt, m.decimals) : 0n; } catch { return 0n; } };
export const useAmount = (amt: string, m?: TokenMeta) => useMemo(() => parseAmount(amt, m), [amt, m]);
export { isAddress, Button };
