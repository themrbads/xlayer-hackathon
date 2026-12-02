import { useEffect, useRef, useState, type ReactNode } from "react";
import { Banner, Button, Card, Field, GroupedAddress, Live, Modal, Reveal, TextInput, AddressInput, AmountInput } from "../ui/components";
import { chainNow } from "../clock";
import { Icon } from "../ui/icons";
import { timeOfDay } from "../ui/format";
import { useV } from "../ctx";
import { vaultAbi } from "../vault";
import { amountText, short, wait, when } from "../words";
import { friendly } from "../errors";
import { AddressVerdict, TokenPick, countdown, isAddress, parseAmount, useToken, waitAdj } from "./shared";
import { Verify, VerifyToggle } from "./Verify";
import { XRay } from "./XRay";
import "./send.css";

type Outcome = { now: boolean } | { error: string } | null;
interface Sent { held: boolean; to: string; amount: bigint; token: string; startedAt: number }

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function Send() {
  const { vault, view, role, known, run, write, busy, client, now, names } = useV();
  const [pick, setPick] = useState("0x0000000000000000000000000000000000000000");
  const [custom, setCustom] = useState("");
  const [to, setTo] = useState("");
  const [amt, setAmt] = useState("");
  const [review, setReview] = useState(false);
  const [sent, setSent] = useState<Sent | null>(null);
  const { token, m } = useToken(pick, custom);
  const amount = parseAmount(amt, m);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    setOutcome(null);
    setChecking(false);
    if (!isAddress(to) || amount === 0n || !/^0x[0-9a-fA-F]{40}$/.test(token)) return;
    let live = true;
    setChecking(true);
    client.simulateContract({ address: vault, abi: vaultAbi, functionName: "send", args: [token as any, to as any, amount], account: view.owner })
      .then((r: any) => { if (live) { setOutcome({ now: !!r.result[0] }); setChecking(false); } })
      .catch((e: any) => { if (live) { setOutcome({ error: friendly(e) }); setChecking(false); } });
    return () => { live = false; };
  }, [to, amount, token, vault, client, view.owner]);

  const isOwner = role === "owner";
  const fast = !!outcome && "now" in outcome && outcome.now;
  const held = !!outcome && "now" in outcome && !outcome.now;
  // while a new check runs, the last answer stays on screen (dimmed) instead of vanishing and coming back;
  // the button still waits for the new answer
  const shownRef = useRef<Outcome>(null);
  const valid = isAddress(to) && amount > 0n;
  if (outcome || !checking || !valid) shownRef.current = valid ? outcome : null;
  const shown = shownRef.current;
  const stale = checking && !outcome;
  const showFast = !!shown && "now" in shown && shown.now;
  const showHeld = !!shown && "now" in shown && !shown.now;
  const ready = isOwner && amount > 0n && isAddress(to) && (fast || held);
  const nameOf = (a: string) => names.get(a);

  // Why a send waits, in the order a person would ask: not saved, still getting ready, over the limit.
  const whyWaits = (): ReactNode => {
    const rec = view.recipients.find((x) => same(x.address, to));
    const info = view.tokens[token];
    if (!rec) return known.some((k) => same(k, to)) ? "It is not a saved address." : "It is a new address.";
    if (rec.activeAt > now) return <Live>{(n) => `This saved address is still getting ready (${countdown(rec.activeAt - n)} left).`}</Live>;
    if (info && amount > info.remaining) return `It is over today's limit. ${amountText(info.remaining, info)} is left for today, so send that much or less to skip the wait.`;
    return view.policy ? "The vault's extra rule (a TapeOut circuit) said it should wait. Review it to see why." : "It is outside the fast lane.";
  };

  // The one line under the amount, and the main button, say what will happen before anything is pressed.
  const label = amount === 0n ? "Enter an amount"
    : checking ? "Checking…"
    : fast ? `Send ${amountText(amount, m)} now`
    : held ? `Start the ${waitAdj(view.delay)} wait`
    : "Review";
  const reason = !isOwner ? "Only the owner key can send."
    : !isAddress(to) ? "Enter the full address you are sending to."
    : amount === 0n ? ""
    : outcome && "error" in outcome ? "This cannot be sent. See the reason above."
    : checking ? "Checking what will happen." : "";

  const start = async () => {
    const startedAt = chainNow();
    const wasFast = fast;
    // One short toast for a held send, because the result card below says the rest.
    const ok = await run("Send", write("send", [token, to, amount]), wasFast ? undefined : { done: "Wait started." });
    if (ok) { setReview(false); setSent({ held: !wasFast, to, amount, token, startedAt }); setAmt(""); setTo(""); }
  };

  if (sent) return <Result sent={sent} again={() => setSent(null)} />;

  return (
    <div className="lk-stack">
      <Card title="Send money out">
        <div className="lk-form">
          <Field label="What to send" children={(id) => <TokenPick id={id} value={pick} setValue={setPick} custom={custom} setCustom={setCustom} />} />
          <Field label="Send to" hint="Paste the full address. We compare it with the ones you know." children={(id) => <AddressInput id={id} value={to} onChange={setTo} />} />
          <AddressVerdict target={to} known={known} view={view} now={now} use="send" />
          {isAddress(to) && <XRay address={to} />}
          <Field label="Amount" aside={view.tokens[token] && <>In vault: {amountText(view.tokens[token].balance, view.tokens[token])}</>}
            children={(id) => <AmountInput id={id} value={amt} onChange={setAmt} symbol={m?.symbol} />} />
          <Reveal show={!!shown && "error" in shown}>{shown && "error" in shown && <Banner tone="danger" title="This cannot be sent">{shown.error}</Banner>}</Reveal>
          <Reveal show={showFast}>
            <div className={"lk-line lk-line-safe" + (stale ? " lk-stale" : "")} role="status">
              <span className="lk-line-ic"><Icon name="check" size={16} /></span>
              <span><b>Goes right away.</b> A saved address, with room left in today's limit. This goes out right away and cannot be undone.</span>
            </div>
          </Reveal>
          <Reveal show={showHeld}>
            <div className={"lk-line lk-line-wait" + (stale ? " lk-stale" : "")} role="status">
              <span className="lk-line-ic"><Icon name="clock" size={16} /></span>
              <span><b>Waits {wait(view.delay)}.</b> {whyWaits()} This will wait, and either key can cancel it before then.</span>
            </div>
          </Reveal>
          <div className="lk-actions lk-send-act">
            <Button size="lg" icon={fast ? "send" : held ? "clock" : "arrow"} disabled={busy || !ready} onClick={() => setReview(true)}>{label}</Button>
            {reason && <span className="lk-sub" id="lk-send-why">{reason}</span>}
          </div>
        </div>
      </Card>

      <Modal open={review} onClose={() => setReview(false)} title="Check before you send"
        footer={<><Button variant="ghost" onClick={() => setReview(false)}>Back</Button>
          <Button loading={busy} icon="send" onClick={start}>{fast ? "Send now" : "Start the wait"}</Button></>}>
        <div className="lk-rv-card">
          <span className="lk-rv-lab">You are sending</span>
          <b className="lk-rv-amt">{amountText(amount, m)}</b>
          <span className="lk-rv-lab">To{nameOf(to) ? `: ${nameOf(to)}` : ""}</span>
          <GroupedAddress address={to} />
        </div>
        <AddressVerdict target={to} known={known} view={view} now={now} use="send" />
        {fast ? (
          <div className="lk-line lk-line-safe"><span className="lk-line-ic"><Icon name="send" size={16} /></span><span><b>This goes out right away.</b> It leaves right away and cannot be undone.</span></div>
        ) : (
          <>
            <p className="lk-rv-head"><Icon name="clock" size={16} /> <b>This will wait {wait(view.delay)}.</b></p>
            <ol className="lk-tl">
              <li className="lk-tl-now"><b>Now: you sign</b><span>The {amountText(amount, m)} stays in the vault. Nothing leaves yet.</span></li>
              <li className="lk-tl-hot"><b>In {wait(view.delay)} it can run</b><span>Until then it only sits in the waiting line.</span></li>
              <li><b>After that anyone can finish it, for 7 days.</b><span>Either key can cancel any time before it runs. After 7 days it expires and the money stays in the vault.</span></li>
            </ol>
          </>
        )}
        <VerifyToggle fast={fast}><Verify send={{ token, to, amount }} finalFast={fast} why={fast ? undefined : whyWaits()} /></VerifyToggle>
      </Modal>
    </div>
  );
}

function Result({ sent, again }: { sent: Sent; again: () => void }) {
  const { view, now, go, names, meta } = useV();
  const nameOf = (a: string) => names.get(a);
  const info = view.tokens[sent.token];
  const text = amountText(sent.amount, info ?? meta(sent.token));
  const who = nameOf(sent.to) ?? short(sent.to);
  // The queued action carries the real time; until it shows up, count from when the wait started.
  const act = view.actions.find((a) => a.kind === 0 && !a.done && !a.cancelled && same(a.to, sent.to) && same(a.token, sent.token) && a.amount === sent.amount);
  const eta = act?.eta ?? sent.startedAt + view.delay;
  const at = eta - now > 20 * 3600 ? when(eta) : timeOfDay(eta);
  return (
    <div className="lk-stack lk-swap-soft">
      <div className={`lk-result ${sent.held ? "lk-result-hot" : "lk-result-ok"}`} role="status">
        <span className="lk-result-chip">{sent.held ? <><Icon name="clock" size={14} /> Held by the latch</> : <><Icon name="check" size={14} /> Sent</>}</span>
        {sent.held ? (
          <>
            <h2>Started. Nothing has left yet.</h2>
            <p><b>{text}</b> is waiting to go to <b>{who}</b>. It can run {eta - now > 20 * 3600 ? "on" : "at"} <b>{at}</b>. Until then it is still in the vault.</p>
            <p>You or your guardian can stop it any time before it runs, from Overview.</p>
          </>
        ) : (
          <>
            <h2>Sent</h2>
            <p><b>{text}</b> went to <b>{who}</b>. It left the vault right away.</p>
          </>
        )}
        <div className="lk-actions">
          <Button icon="home" onClick={() => go("home")}>See it on Overview</Button>
          <Button variant="secondary" icon="send" onClick={again}>Send another</Button>
        </div>
      </div>
      <SaveOffer to={sent.to} />
    </div>
  );
}

/** After a send to an address that is not saved: offer to save it, with a name that stays in this browser. */
function SaveOffer({ to }: { to: string }) {
  const { view, now, names, run, write, busy } = useV();
  const nameOf = (a: string) => names.get(a);
  const [name, setName] = useState("");
  const [off, setOff] = useState(false);
  const rec = view.recipients.find((x) => same(x.address, to));
  if (rec) {
    return (
      <div className="lk-line lk-line-safe" role="status">
        <span className="lk-line-ic"><Icon name="check" size={16} /></span>
        <span><b>{nameOf(to) ?? "This address"} is saved.</b> {rec.activeAt > now ? <Live>{(n) => `Ready in ${countdown(rec.activeAt - n)}. Until then a send to it waits.`}</Live> : "Sends to it can go right away."}</span>
      </div>
    );
  }
  if (off) return null;
  const save = async () => {
    const ok = await run("Save address", write("addRecipient", [to]), { done: `Saved. It works as the fast lane in ${wait(view.delay)}.` });
    if (ok && name.trim()) names.set(to, name);
  };
  return (
    <Card title="Save this address for next time?">
      <div className="lk-form">
        <p className="lk-sub">A saved address can receive money right away, within the daily limit. A newly saved one waits {wait(view.delay)} before it becomes the fast lane, and until then sends to it still wait. Either key can remove it again, instantly.</p>
        <Field label="Name (optional)" hint="Kept in this browser only. The vault stores just the address." children={(id) => <TextInput id={id} value={name} maxLength={40} placeholder="Rent" autoComplete="off" onChange={(e) => setName(e.target.value)} />} />
        <div className="lk-actions">
          <Button icon="plus" loading={busy} onClick={save}>Save this address</Button>
          <Button variant="ghost" disabled={busy} onClick={() => setOff(true)}>Not now</Button>
        </div>
      </div>
    </Card>
  );
}
