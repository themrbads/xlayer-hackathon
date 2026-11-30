import { useEffect, useMemo, useState } from "react";
import { Banner, Button, Card, EmptyState, Field, List, Row, AddressInput, AmountInput, TextInput, Segmented, AddressChip } from "../ui/components";
import { useV } from "../ctx";
import { vaultAbi } from "../vault";
import { amountText, short, wait, when } from "../words";
import { friendly } from "../errors";
import { AddressVerdict, TokenPick, isAddress, parseAmount, useToken } from "./shared";

export function Approvals() {
  const { vault, view, role, known, run, write, busy, client, now, meta, explorer } = useV();
  const [pick, setPick] = useState(Object.keys(view.tokens).find((t) => t !== "0x0000000000000000000000000000000000000000") ?? "custom");
  const [custom, setCustom] = useState("");
  const [spender, setSpender] = useState("");
  const [amt, setAmt] = useState("");
  const [hours, setHours] = useState<number>(24);
  const { token, m } = useToken(pick, custom);
  const unlimited = /^(max|unlimited|∞)$/i.test(amt.trim());
  const amount = useMemo(() => (unlimited ? 0n : parseAmount(amt, m)), [amt, m, unlimited]);
  const secs = BigInt(hours * 3600);
  const [preview, setPreview] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setPreview(null);
    if (!isAddress(spender) || amount === 0n || !/^0x[0-9a-fA-F]{40}$/.test(token)) return;
    let live = true;
    client.simulateContract({ address: vault, abi: vaultAbi, functionName: "approveSpender", args: [token as any, spender as any, amount, secs], account: view.owner })
      .then((r: any) => live && setPreview({ ok: true, text: `${r.result[0] ? "Set right away." : "Will wait " + wait(view.delay) + " first."} ${short(spender)} can then spend up to ${amountText(amount, m)} until ${when(view.now + Number(secs))}.` }))
      .catch((e: any) => live && setPreview({ ok: false, text: friendly(e) }));
    return () => { live = false; };
  }, [spender, amount, secs, token, vault, client, view.owner, view.delay, view.now, m]);

  const keys = role === "owner" || role === "guardian";
  return (
    <div className="lk-stack">
      <Banner tone="guard" icon="key" title="Every approval has a limit and an end date">Apps that ask for unlimited approval are how many drains start. Here that option does not exist.</Banner>
      <Card title="Let an app spend">
        <div className="lk-form">
          <Field label="Token" children={(id) => <TokenPick id={id} value={pick} setValue={setPick} custom={custom} setCustom={setCustom} />} />
          <Field label="App or contract that may spend" children={(id) => <AddressInput id={id} value={spender} onChange={setSpender} />} />
          <AddressVerdict target={spender} known={known} view={view} now={now} />
          <Field label="Most it can spend" children={(id) => <AmountInput id={id} value={amt} onChange={setAmt} symbol={m?.symbol} />} />
          <Field label="For how long" children={() => <Segmented label="Duration" value={hours} onChange={setHours} options={[{ value: 1, label: "1 hour" }, { value: 24, label: "1 day" }, { value: 168, label: "7 days" }]} />} />
          {unlimited && <Banner tone="danger" title="Unlimited is refused">Type a number instead.</Banner>}
          {preview && <Banner tone={preview.ok ? "wait" : "danger"} icon={preview.ok ? "info" : "warn"}>{preview.text}</Banner>}
          <div className="lk-actions">
            <Button size="lg" disabled={busy || role !== "owner" || amount === 0n || !isAddress(spender) || (preview ? !preview.ok : true)} loading={busy}
              onClick={() => run("Approval", write("approveSpender", [token, spender, amount, secs]))}>Approve with a limit</Button>
            {role !== "owner" && <span className="lk-sub">Only the owner key can approve.</span>}
          </div>
        </div>
      </Card>

      <Card title="Approvals given">
        {view.approvals.length === 0 ? <EmptyState icon="key" title="No approvals">No app can spend from this vault right now.</EmptyState> : (
          <List>{view.approvals.map((p) => {
            const done = now >= p.expiry;
            return (
              <Row key={p.token + p.spender} icon="key" tone={done ? "neutral" : "guard"}
                title={<>{meta(p.token)?.symbol ?? short(p.token)} for <AddressChip address={p.spender} explorer={explorer} /></>}
                meta={done ? "Ended " + when(p.expiry) : "Ends " + when(p.expiry)}
                right={done
                  ? <Button size="sm" variant="secondary" disabled={busy} onClick={() => run("Clear", write("expireApproval", [p.token, p.spender]))}>Clear it</Button>
                  : keys && <Button size="sm" variant="danger" disabled={busy} onClick={() => run("Revoke", write("revokeApproval", [p.token, p.spender]))}>Revoke now</Button>} />
            );
          })}</List>
        )}
      </Card>
    </div>
  );
}
export { TextInput };
