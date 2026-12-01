// Address X-ray: what X Layer and this vault know about an address, in plain words, with one verdict line.
import { useEffect, useState } from "react";
import { formatEther, getAddress, type Address } from "viem";
import { Skeleton } from "../ui/components";
import { Icon } from "../ui/icons";
import { useV } from "../ctx";
import { vaultAbi } from "../vault";
import { checkAddress, isAddress } from "../lookalike";
import { short } from "../words";
import { chainFacts, DUST_BLOCKS, recentTransfers, verdict, type ChainFacts, type Dust, type VaultFacts } from "../xray";
import "./verify.css";

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const okb = (w: bigint) => { const n = Number(formatEther(w)); return n === 0 ? "0" : n < 0.0001 ? "less than 0.0001" : n.toLocaleString(undefined, { maximumFractionDigits: 4 }); };

export function XRay({ address }: { address: string }) {
  const { client, vault, view, known, names, now } = useV();
  const ok = isAddress(address);
  const a = ok ? getAddress(address.trim()) : null;
  const [chain, setChain] = useState<ChainFacts | null | "error">(null);
  const [twin, setTwin] = useState<string | undefined>();
  const [paid, setPaid] = useState<boolean | undefined>();
  const [dust, setDust] = useState<Dust[] | null | "error">(null);

  useEffect(() => {
    setChain(null); setTwin(undefined); setPaid(undefined); setDust(null);
    if (!a) return;
    const stop = new AbortController();
    const t = setTimeout(() => {
      chainFacts(client, a).then((c) => !stop.signal.aborted && setChain(c), () => !stop.signal.aborted && setChain("error"));
      if (view.version === 2) {
        client.readContract({ address: vault, abi: vaultAbi, functionName: "twinOf", args: [a] } as any)
          .then((t) => !stop.signal.aborted && setTwin(BigInt(t as string) === 0n ? undefined : (t as string)), () => {});
        client.readContract({ address: vault, abi: vaultAbi, functionName: "paidBefore", args: [a] } as any)
          .then((p) => !stop.signal.aborted && setPaid(Boolean(p)), () => {});
      }
      recentTransfers(client, a, [vault, view.owner as Address], stop.signal)
        .then((r) => !stop.signal.aborted && setDust(r.found), (e) => !stop.signal.aborted && e?.name !== "AbortError" && setDust("error"));
    }, 300); // wait until the typing stops
    return () => { clearTimeout(t); stop.abort(); };
  }, [a, client, vault, view.owner, view.version]);

  if (!a) return null;

  const rec = view.recipients.find((r) => same(r.address, a));
  const look = checkAddress(a, known);
  const twinAddr = twin ?? (look.verdict === "lookalike" ? look.closest?.address : undefined);
  const paidBefore = paid ?? view.counterparties.some((c) => same(c, a));
  const v: VaultFacts = {
    saved: rec ? (rec.activeAt > now ? "ready-soon" : "active") : null,
    paidBefore, twin: twinAddr, twinName: twinAddr ? names.get(twinAddr) ?? short(twinAddr) : undefined,
    isVaultKey: same(a, vault) ? "vault" : same(a, view.owner) ? "owner" : same(a, view.guardian) ? "guardian" : undefined,
  };
  const c = chain && chain !== "error" ? chain : null;
  const d = dust && dust !== "error" ? dust : null;
  const sum = verdict(c, v, d);
  const loading = chain === null || dust === null;
  const zero = d?.filter((x) => x.value === 0n).length ?? 0;

  return (
    <section className="lk-xr" aria-label="Address X-ray" aria-busy={loading}>
      <div className="lk-xr-head">
        <h4><Icon name="eye" size={15} /> What X Layer knows about this address</h4>
      </div>
      <p className={`lk-xr-verdict ${sum.tone}`} role={sum.tone === "danger" ? "alert" : "status"} data-testid="xray-verdict" data-tone={sum.tone}>
        <Icon name={sum.tone === "safe" ? "check" : sum.tone === "danger" ? "warn" : "info"} size={16} />
        <span>{loading && sum.tone !== "danger" ? "Checking…" : sum.text}</span>
      </p>
      <ul className="lk-xr-facts">
        {v.twin ? <li className="bad"><i />Looks like {v.twinName}, an address you know</li>
          : <li className="good"><i />Not a look-alike of any address you know</li>}
        {v.saved === "active" ? <li className="good"><i />Saved in this vault and ready</li>
          : v.saved === "ready-soon" ? <li className="warn"><i />Saved in this vault, still getting ready</li>
          : <li><i />Not saved in this vault</li>}
        {v.paidBefore ? <li className="good"><i />This vault has paid it before</li> : <li><i />This vault has never paid it</li>}
        {chain === null ? <li><Skeleton h={14} w={160} /></li>
          : chain === "error" ? <li><i />Could not read it from the chain</li>
          : <>
              <li className={!chain.contract && chain.nonce === 0 ? "warn" : ""}><i />{chain.contract ? "An app (a contract), not a personal wallet" : chain.nonce === 0 ? "Has never sent a transaction" : `A wallet that has sent ${chain.nonce.toLocaleString()} transaction${chain.nonce === 1 ? "" : "s"}`}</li>
              <li><i />Holds {okb(chain.balance)} OKB</li>
            </>}
        {dust === null ? <li><Skeleton h={14} w={180} /></li>
          : dust === "error" ? <li><i />Could not check recent token transfers</li>
          : dust.length === 0 ? <li className="good"><i />No token transfers to you in the latest {DUST_BLOCKS.toLocaleString()} blocks</li>
          : <li className={zero ? "bad" : "warn"}><i />Sent tokens to you {dust.length} time{dust.length === 1 ? "" : "s"} lately{zero ? `, ${zero} of them empty (a scam sign)` : ""}</li>}
      </ul>
    </section>
  );
}
