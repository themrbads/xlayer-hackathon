import { useEffect, useState } from "react";
import { Banner, Button, Card, Field, Modal, AddressInput, AmountInput } from "../ui/components";
import { Icon } from "../ui/icons";
import { useV } from "../ctx";
import { vaultAbi } from "../vault";
import { amountText, short, wait } from "../words";
import { friendly } from "../errors";
import { AddressVerdict, TokenPick, isAddress, parseAmount, useToken } from "./shared";

export function Send() {
  const { vault, view, role, known, run, write, busy, client, now } = useV();
  const [pick, setPick] = useState("0x0000000000000000000000000000000000000000");
  const [custom, setCustom] = useState("");
  const [to, setTo] = useState("");
  const [amt, setAmt] = useState("");
  const [review, setReview] = useState(false);
  const { token, m } = useToken(pick, custom);
  const amount = parseAmount(amt, m);
  const [outcome, setOutcome] = useState<{ now: boolean } | { error: string } | null>(null);

  useEffect(() => {
    setOutcome(null);
    if (!isAddress(to) || amount === 0n || !/^0x[0-9a-fA-F]{40}$/.test(token)) return;
    let live = true;
    client.simulateContract({ address: vault, abi: vaultAbi, functionName: "send", args: [token as any, to as any, amount], account: view.owner })
      .then((r: any) => live && setOutcome({ now: !!r.result[0] }))
      .catch((e: any) => live && setOutcome({ error: friendly(e) }));
    return () => { live = false; };
  }, [to, amount, token, vault, client, view.owner]);

  const isOwner = role === "owner";
  const ready = isOwner && amount > 0n && isAddress(to) && outcome && !("error" in outcome);

  return (
    <div className="lk-stack">
      <Card title="Send money out">
        <div className="lk-form">
          <Field label="What to send" children={(id) => <TokenPick id={id} value={pick} setValue={setPick} custom={custom} setCustom={setCustom} />} />
          <Field label="Send to" hint="Paste the full address. We compare it with the ones you know." children={(id) => <AddressInput id={id} value={to} onChange={setTo} />} />
          <AddressVerdict target={to} known={known} view={view} now={now} />
          <Field label="Amount" aside={view.tokens[token] && <>In vault: {amountText(view.tokens[token].balance, view.tokens[token])}</>}
            children={(id) => <AmountInput id={id} value={amt} onChange={setAmt} symbol={m?.symbol} />} />
          {outcome && ("error" in outcome
            ? <Banner tone="danger" title="This cannot be sent">{outcome.error}</Banner>
            : outcome.now
              ? <Banner tone="safe" title="This goes out right away">It is a saved address and inside today's limit. One transaction.</Banner>
              : <Banner tone="wait" title={`This will wait ${wait(view.delay)}`}>It goes into the waiting line. Either key can cancel it before then.</Banner>)}
          <div className="lk-actions">
            <Button size="lg" icon="arrow" disabled={busy || !ready} onClick={() => setReview(true)}>Review</Button>
            {!isOwner && <span className="lk-sub">Only the owner key can send.</span>}
          </div>
        </div>
      </Card>

      <Modal open={review} onClose={() => setReview(false)} title="Check before you send"
        footer={<><Button variant="ghost" onClick={() => setReview(false)}>Back</Button>
          <Button loading={busy} icon="send" onClick={async () => { const ok = await run("Send", write("send", [token, to, amount])); if (ok) { setReview(false); setAmt(""); setTo(""); } }}>
            {outcome && "now" in outcome && outcome.now ? "Send now" : "Start the wait"}</Button></>}>
        <div className="lk-sum"><span>Amount</span><b>{amountText(amount, m)}</b></div>
        <div className="lk-sum"><span>To</span><b className="mono">{short(to)}</b></div>
        <AddressVerdict target={to} known={known} view={view} now={now} />
        <p className="lk-sub"><Icon name="clock" size={14} /> {outcome && "now" in outcome && outcome.now ? "It leaves immediately. This cannot be undone." : `It waits ${wait(view.delay)} first. You can cancel in that time.`}</p>
      </Modal>
    </div>
  );
}
