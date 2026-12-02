import { useEffect, useMemo, useState } from "react";
import { formatUnits } from "viem";
import { Badge, Banner, Button, Card, EmptyState, Field, AddressInput, AmountInput, Live, Reveal, Segmented, AddressChip, TokenAvatar } from "../ui/components";
import { useV } from "../ctx";
import { vaultAbi } from "../vault";
import { amountText, short, wait, when, type TokenMeta } from "../words";
import { friendly } from "../errors";
import { AddressVerdict, TokenPick, isAddress, parseAmount, useToken } from "./shared";
import "./records.css";

/** Ready-made amounts for the "unlimited" refusal: round numbers in the token's units that the vault actually holds, or half the balance if it holds less than the smallest. */
function presets(m: TokenMeta, balance: bigint | undefined): { label: string; fill: string }[] {
  const unit = 10n ** BigInt(m.decimals);
  const round = [10n, 100n, 1000n].map((n) => ({ label: amountText(n * unit, m), fill: String(n), raw: n * unit }));
  const fit = balance && balance > 0n ? round.filter((p) => p.raw <= balance) : round;
  if (fit.length) return fit;
  const half = (balance ?? 0n) / 2n;
  return half > 0n ? [{ label: amountText(half, m), fill: formatUnits(half, m.decimals) }] : round;
}

export function Approvals() {
  const { vault, view, role, known, run, write, busy, client, now, meta, explorer, names } = useV();
  const [pick, setPick] = useState(Object.keys(view.tokens).find((t) => t !== "0x0000000000000000000000000000000000000000") ?? "custom");
  const [custom, setCustom] = useState("");
  const [spender, setSpender] = useState("");
  const [amt, setAmt] = useState("");
  const [hours, setHours] = useState<number>(24);
  const { token, m } = useToken(pick, custom);
  const unlimited = /^(max|unlimited|∞)$/i.test(amt.trim());
  const amount = useMemo(() => (unlimited ? 0n : parseAmount(amt, m)), [amt, m, unlimited]);
  const secs = BigInt(hours * 3600);
  const [preview, setPreview] = useState<{ ok: boolean; fast?: boolean; text: string } | null>(null);
  const [checking, setChecking] = useState(false);

  // a new check keeps the last answer on screen (dimmed) until it is back, so the banner does not blink
  useEffect(() => {
    if (!isAddress(spender) || amount === 0n || !/^0x[0-9a-fA-F]{40}$/.test(token)) { setPreview(null); setChecking(false); return; }
    let live = true;
    setChecking(true);
    client.simulateContract({ address: vault, abi: vaultAbi, functionName: "approveSpender", args: [token as any, spender as any, amount, secs], account: view.owner })
      .then((r: any) => live && setPreview({ ok: true, fast: !!r.result[0], text: r.result[0] ? "This goes in right away." : `This will wait ${wait(view.delay)} first. Either key can cancel it while it waits.` }))
      .catch((e: any) => live && setPreview({ ok: false, text: friendly(e) }))
      .finally(() => live && setChecking(false));
    return () => { live = false; };
  }, [spender, amount, secs, token, vault, client, view.owner, view.delay, m]);

  const keys = role === "owner" || role === "guardian";
  const ready = isAddress(spender) && amount > 0n && !!m;
  const balance = view.tokens[token]?.balance;
  const who = (a: string) => names.get(a) ?? short(a);
  const offers = unlimited && m ? presets(m, balance) : [];

  return (
    <div className="lk-stack">
      <Banner tone="guard" icon="key" title="Every approval has a limit and an end date">Apps that ask for unlimited approval are how many drains start. Here that option does not exist.</Banner>
      <Card title="Approvals given">
        {view.approvals.length === 0 ? <EmptyState icon="key" title="No approvals">No app can spend from this vault right now.</EmptyState> : (
          <>
          <div className="lk-appr-head" aria-hidden="true"><span>Token</span><span>Spender</span><span>Used</span><span>Expires</span><span /></div>
          <ul className="lk-appr">{view.approvals.map((p) => {
            const done = now >= p.expiry;
            const tm = meta(p.token);
            const sym = tm?.symbol ?? short(p.token);
            const used = p.amount > p.left ? p.amount - p.left : 0n;
            const pct = p.amount > 0n ? Number((used * 1000n) / p.amount) / 10 : 0;
            const name = names.get(p.spender);
            return (
              <li key={p.token + p.spender} className={"lk-appr-item" + (done ? " ended" : "")}>
                <div className="lk-appr-tok">
                  <TokenAvatar symbol={tm?.symbol} size={32} />
                  <span className="lk-appr-tx"><b>{sym}</b><small>up to {amountText(p.amount, tm)}</small></span>
                </div>
                <div className="lk-appr-sp">
                  <span className="lk-appr-lab">Spender</span>
                  {name && <span className="lk-appr-names">{name}</span>}
                  <AddressChip address={p.spender} explorer={explorer} />
                </div>
                <div className="lk-appr-used">
                  <span className="lk-appr-lab">Used</span>
                  <span>{used === 0n ? "Not used yet" : `Used ${amountText(used, tm)} of ${amountText(p.amount, tm)}`}</span>
                  <div className="lk-appr-meter" role="img" aria-label={`${pct} percent used`}><i style={{ width: `${pct}%` }} /></div>
                  <small>{amountText(p.left, tm)} left</small>
                </div>
                <div className="lk-appr-end">
                  <span className="lk-appr-lab">Expires</span>
                  <Badge tone={done ? "neutral" : "guard"} icon="clock">{done ? "Ended" : <Live>{(n) => `Expires in ${wait(p.expiry - n)}`}</Live>}</Badge>
                  <small>{done ? "Ended" : "Ends"} {when(p.expiry)}</small>
                </div>
                {done
                  ? <div className="lk-appr-act"><Button variant="secondary" disabled={busy} onClick={() => run("Clear", write("expireApproval", [p.token, p.spender]))}>Clear it</Button></div>
                  : keys ? <div className="lk-appr-act"><Button variant="danger" icon="x" disabled={busy} aria-label={`Revoke ${sym} approval for ${name ?? short(p.spender)}`} onClick={() => run("Revoke", write("revokeApproval", [p.token, p.spender]))}>Revoke</Button></div>
                  : <div className="lk-appr-act" />}
              </li>
            );
          })}</ul>
          </>
        )}
      </Card>
      <Card title="Let an app spend">
        <div className="lk-form">
          <Field label="Token" children={(id) => <TokenPick id={id} value={pick} setValue={setPick} custom={custom} setCustom={setCustom} />} />
          <Field label="App or contract that may spend" children={(id) => <AddressInput id={id} value={spender} onChange={setSpender} />} />
          <AddressVerdict target={spender} known={known} view={view} now={now} />
          <Field label="Most it can spend" children={(id) => (
            <>
              <AmountInput id={id} value={amt} onChange={setAmt} symbol={m?.symbol} />
              <Reveal show={unlimited}>
                <div className="lk-refuse">
                  <Banner tone="danger" title="Unlimited is refused">An app with unlimited approval can empty the vault. Pick the amount this one job needs.</Banner>
                  {offers.length > 0 && (
                    <>
                      <span className="lk-refuse-ask" id="lk-offer">Use one of these instead, or type your own.</span>
                      <div className="lk-pills" role="group" aria-labelledby="lk-offer">
                        {offers.map((p) => <button type="button" key={p.fill} className="lk-pill" onClick={() => setAmt(p.fill)}>Use {p.label}</button>)}
                      </div>
                    </>
                  )}
                </div>
              </Reveal>
            </>
          )} />
          <Field label="For how long" children={() => <Segmented label="Duration" value={hours} onChange={setHours} options={[{ value: 1, label: "1 hour" }, { value: 24, label: "1 day" }, { value: 168, label: "7 days" }]} />} />

          <div className={"lk-promise" + (ready ? "" : " lk-promise-empty")} role="status" aria-live="polite" aria-label="What you are allowing">
            {ready && m ? (
              <>
                <span><b>{who(spender)}</b> can take up to <b>{amountText(amount, m)}</b> from this vault, until <b>{when(now + Number(secs))}</b>. After that it can take nothing.</span>
                <span className="lk-promise-worst">
                  Worst case: if this app turns out to be bad, you lose {amountText(amount, m)}, and not more than that through this approval.
                  {balance !== undefined && ` The vault holds ${amountText(balance, m)} now${amount > balance ? ", so the app could also take later deposits up to the limit" : ""}.`}
                </span>
              </>
            ) : "Fill in the app, the most it can spend and for how long. What you are allowing is written out here before you confirm."}
          </div>

          <Reveal show={!!preview}>
            {preview && <div className={checking ? "lk-stale" : undefined}><Banner tone={preview.ok ? (preview.fast ? "safe" : "wait") : "danger"} icon={preview.ok ? (preview.fast ? "check" : "clock") : "warn"}>{preview.text}</Banner></div>}
          </Reveal>
          <div className="lk-actions">
            <Button size="lg" disabled={busy || checking || role !== "owner" || amount === 0n || !isAddress(spender) || (preview ? !preview.ok : true)} loading={busy}
              onClick={() => run("Approval", write("approveSpender", [token, spender, amount, secs]))}>Approve with a limit</Button>
            {role !== "owner" && <span className="lk-sub">Only the owner key can approve.</span>}
          </div>
        </div>
      </Card>
    </div>
  );
}
