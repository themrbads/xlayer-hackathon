import { useCallback, useState, type ReactNode } from "react";
import { AddressTag, AutoHeight, Badge, Button, Card, Disclosure, EmptyState, Fiat, GroupedAddress, Identicon, Live, LiveRing, Modal, NetworkBadge, Reveal, TokenAvatar } from "../ui/components";
import { Icon, type IconName } from "../ui/icons";
import { clock, span, timeOfDay } from "../ui/format";
import { useV } from "../ctx";
import { amountText, describeAction, describeConfig, rulesNow, short, wait, when, NATIVE } from "../words";
import type { ActionRow, TokenInfo, View } from "../types";
import { AgentAsked, AgentBadge } from "./Agent";
import "./home.css";

const GRACE = 7 * 24 * 3600;
const open = (a: ActionRow, now: number) => !a.done && !a.cancelled && now <= a.eta + GRACE;
const same = (x: string, y: string) => x.toLowerCase() === y.toLowerCase();

type Kind = "send" | "approval" | "change";
const kindOf = (a: ActionRow): Kind => (a.kind === 0 ? "send" : a.kind === 1 ? "approval" : "change");
const WORDS: Record<Kind, { a: string; stop: string; lapse: string; still: string }> = {
  send: { a: "A send", stop: "Stop this send", lapse: "nothing is sent", still: "Still in the vault. Nothing has left." },
  approval: { a: "An approval", stop: "Stop this approval", lapse: "nothing is approved", still: "Still in the vault. Nothing is approved yet." },
  change: { a: "A setting change", stop: "Stop this change", lapse: "nothing changes", still: "Nothing moves. The setting has not changed yet." },
};

/** "11:24 AM" for today, a full date and time for another day. */
const clockAt = (ts: number, now: number) => (new Date(ts * 1000).toDateString() === new Date(now * 1000).toDateString() ? timeOfDay(ts) : when(ts));
/** Which key an address is, in words. */
const keyName = (by: string, v: View) => (same(by, v.owner) ? "the owner key" : same(by, v.guardian) ? "the guardian key" : short(by));

/** Who queued an action and when, from the activity list the app already read. */
const startedBy = (a: ActionRow, v: View) => {
  const q = v.activity.find((i) => i.name === "Queued" && i.args?.id === a.id);
  return q ? { by: q.args.by as string, time: q.time } : undefined;
};

// what a person left alone on this phone (this tab only, nothing goes to the chain)
const leftKey = (vault: string) => `lk-left:${vault.toLowerCase()}`;
const readLeft = (vault: string) => { try { return new Set<string>(JSON.parse(sessionStorage.getItem(leftKey(vault)) || "[]")); } catch { return new Set<string>(); } };

type Sheet = { t: "freeze" } | { t: "stop"; a: ActionRow } | { t: "leave"; a: ActionRow } | null;

export function Home() {
  const { view, role, now, busy, run, write, meta, go, vault } = useV();
  const [sheet, setSheet] = useState<Sheet>(null);
  const [result, setResult] = useState<ReactNode>(null);
  const [left, setLeft] = useState(() => readLeft(vault));
  const close = useCallback(() => setSheet(null), []);

  const waiting = view.actions.filter((a) => open(a, now));
  const keys = role === "owner" || role === "guardian";
  const fastFor = view.recipients.filter((r) => r.activeAt <= now).length;
  // the guardian first sees one screen about the soonest item, unless they already chose to leave it
  const primary = role === "guardian" && !view.frozen ? [...waiting].sort((x, y) => x.eta - y.eta).find((a) => !left.has(String(a.id))) : undefined;
  const cards = waiting.filter((a) => a !== primary);

  async function cancel(a: ActionRow) {
    const k = kindOf(a);
    const ok = await run("Cancel", write("cancel", [a.id]));
    setSheet(null);
    if (!ok) return;
    const t = meta(a.token);
    setResult(
      <>
        <h3>Cancelled. Nothing was sent.</h3>
        <p>
          {k === "send" ? `The ${amountText(a.amount, t)} is still in the vault.` : k === "approval" ? "Nothing was approved. The vault's tokens are untouched." : "The setting did not change."}
          {role === "guardian" ? " The owner can start it again if it was real. It shows in Activity." : " It shows in Activity."}
        </p>
      </>,
    );
  }
  async function freeze() { if (await run("Freeze", write("freeze", []))) setSheet(null); }
  function leave(a: ActionRow) {
    const next = new Set(left); next.add(String(a.id));
    try { sessionStorage.setItem(leftKey(vault), JSON.stringify([...next])); } catch { /* private mode: it lasts until the page reloads */ }
    setLeft(next); setSheet(null);
  }
  const stopAsk = (a: ActionRow) => (role === "owner" ? cancel(a) : setSheet({ t: "stop", a }));

  // while a sheet is open the page behind it is inert, so only one "Freeze everything" button exists for keyboards and readers
  const lock = sheet ? ({ inert: "", "aria-hidden": true } as object) : {};

  return (
    <>
      <div className="lk-stack lk-home" {...lock}>
        <Reveal show={!!primary}>
          {primary && <GuardianScreen a={primary} onStop={() => setSheet({ t: "stop", a: primary })} onFreeze={() => setSheet({ t: "freeze" })} onLeave={() => setSheet({ t: "leave", a: primary })} onRelease={() => run("Release", write("release", [primary.id]))} />}
        </Reveal>

        {/* frozen goes to the top; the two places fold in and out together, so the card seems to move instead of jumping */}
        <Reveal show={view.frozen}><Status frozen waiting={waiting} keys={keys} fastFor={fastFor} /></Reveal>

        <Balance waiting={waiting} actions={keys && !view.frozen && (role === "owner" || !primary) ? (
          <div className="lk-acts" role="group" aria-label="Actions">
            {role === "owner" && <RoundAction icon="send" label="Send" tone="primary" onClick={() => go("send")} />}
            {role === "owner" && <RoundAction icon="key" label="Let an app spend" onClick={() => go("approvals")} />}
            {!primary && <RoundAction icon="snow" label="Freeze" name="Freeze everything" tone="danger" disabled={busy} onClick={() => setSheet({ t: "freeze" })} />}
          </div>
        ) : null} />

        <Reveal show={!view.frozen}><Status frozen={false} waiting={waiting} keys={keys} fastFor={fastFor} /></Reveal>

        <Reveal show={!!result}>
          <Card tone="safe">
            <div className="lk-result" role="status">
              {result}
              <div><Button size="sm" variant="secondary" onClick={() => setResult(null)}>Got it</Button></div>
            </div>
          </Card>
        </Reveal>

        <Reveal show={cards.length > 0}>
          <section className="lk-stack" aria-label="Waiting">
            <h2 className="lk-h2">Waiting <Badge tone="wait">{waiting.length}</Badge></h2>
            {cards.map((a) => <WaitingCard key={String(a.id)} a={a} left={left.has(String(a.id))} onStop={() => stopAsk(a)} />)}
          </section>
        </Reveal>

        <Reveal show={waiting.length === 0 && !view.frozen}>
          <Card><EmptyState icon="clock" title="Nothing is waiting">When a send is not to a saved address, or is over the daily limit, it shows up here with a countdown.</EmptyState></Card>
        </Reveal>
      </div>

      <Modal open={sheet?.t === "freeze"} title="Freeze everything?" onClose={close}
        footer={<><Button variant="secondary" onClick={close}>Not now</Button><Button variant="danger" icon="snow" disabled={busy} onClick={freeze}>Freeze everything</Button></>}>
        <div className="lk-two">
          <div className="stops"><b>Stops</b><ul><li>Every send</li><li>Every approval</li><li>Held items from running</li></ul></div>
          <div className="keeps"><b>Does not stop</b><ul><li>Either key cancelling held items</li><li>Either key revoking an approval. One already given still works until it is revoked</li><li>Money already sent</li></ul></div>
        </div>
        <p className="lk-sheet-line">Either key freezes. Both keys unfreeze.</p>
      </Modal>

      <Modal open={sheet?.t === "stop"} title={sheet?.t === "stop" ? `${WORDS[kindOf(sheet.a)].stop}?` : "Stop?"} onClose={close}
        footer={sheet?.t === "stop" && <><Button variant="secondary" onClick={close}>Back</Button><Button variant="danger" icon="x" disabled={busy} onClick={() => cancel(sheet.a)}>{WORDS[kindOf(sheet.a)].stop}</Button></>}>
        <p>Nothing leaves the vault. The owner can start it again if it was real.</p>
      </Modal>

      <Modal open={sheet?.t === "leave"} title="Leave it as it is?" onClose={close}
        footer={sheet?.t === "leave" && <><Button variant="secondary" onClick={close}>Back</Button><Button onClick={() => leave(sheet.a)}>It was me, leave it</Button></>}>
        <p className="lk-sheet-line">This does not approve anything.</p>
        <p>It only hides this screen on this device for now. {sheet?.t === "leave" && <>It still runs at {clockAt(sheet.a.eta, now)} unless a key stops it, and then anyone can finish it. You can stop it from the waiting list below any time before then.</>}</p>
      </Modal>
    </>
  );
}

// ------------------------------------------------------------- status line
const COVERS = [
  "A stolen owner key: sends to new addresses wait, and the guardian can cancel them",
  "Look-alike addresses are flagged before you send",
  "Approvals are capped and expire. Unlimited is refused",
  "Either key can freeze",
];
const NOT_COVERS = [
  "Someone who has both keys",
  "A wrong address you saved yourself. Saved addresses send fast, up to the daily limit",
  "The code being unaudited",
  "What happens outside this vault",
];

function Status({ frozen, waiting, keys, fastFor }: { frozen: boolean; waiting: ActionRow[]; keys: boolean; fastFor: number }) {
  const { view, role, now, busy, run, write } = useV();

  if (frozen) {
    const mine = role === "owner" ? view.ownerUnfreeze : view.guardianUnfreeze;
    const by = view.frozenBy;
    return (
      <Card tone="danger" className="lk-hero">
        <div className="lk-hero-in">
          <span className="lk-hero-ic bad"><Icon name="snow" size={30} /></span>
          <div className="lk-status-body">
            <h2>Frozen</h2>
            <p>
              Nothing can be sent, approved or run.
              {by && <> Frozen by {keyName(by.by, view)}{by.time ? ` at ${clockAt(by.time, now)}` : ""}.</>}
              {" "}Both keys must agree to unfreeze.
            </p>
            <div className="lk-hero-meta">
              <Badge tone={view.ownerUnfreeze ? "safe" : "neutral"} icon={view.ownerUnfreeze ? "check" : "clock"}>Owner {view.ownerUnfreeze ? "agreed" : "has not agreed"}</Badge>
              <Badge tone={view.guardianUnfreeze ? "safe" : "neutral"} icon={view.guardianUnfreeze ? "check" : "clock"}>Guardian {view.guardianUnfreeze ? "agreed" : "has not agreed"}</Badge>
            </div>
            {keys && mine && <p className="lk-status-agree" role="status">Your agreement is recorded. Waiting for the other key.</p>}
          </div>
          {keys && <Button variant="secondary" icon="unlock" disabled={busy || mine} onClick={() => run("Unfreeze request", write("requestUnfreeze", []))}>Agree to unfreeze</Button>}
        </div>
      </Card>
    );
  }

  const hot = waiting.length > 0;
  const one = waiting.length === 1 ? waiting[0] : undefined;
  const started = one ? startedBy(one, view) : undefined;
  return (
    <Card tone={hot ? "wait" : "safe"} className="lk-hero lk-hero-top">
      {/* waiting <-> protected: the words fade over and the card eases to its new height */}
      <AutoHeight>
      <div className="lk-hero-in">
        <span className={hot ? "lk-hero-ic wait" : "lk-hero-ic"}><Icon name={hot ? "clock" : "lock"} size={30} /></span>
        <div className="lk-status-body">
          <div className="lk-status-words lk-swap" key={hot ? "hot" : "calm"}>
          {hot ? (
            <>
              <h2>{one ? `${WORDS[kindOf(one)].a} is waiting` : `${waiting.length} things are waiting`}</h2>
              <p>
                The latch is holding {one ? "it" : "them"}, and either key can stop {one ? "it" : "them"}.
                {started?.time ? <Live>{(n) => ` Started ${span(Math.max(0, n - started.time!))} ago.`}</Live> : ""} Look, then cancel or let {one ? "it" : "them"} run.
              </p>
            </>
          ) : (
            <>
              <h2>Protected</h2>
              <p>
                {fastFor > 0
                  ? <>Money leaves fast only to {fastFor} saved {fastFor === 1 ? "address" : "addresses"}, up to a daily limit. </>
                  : <>No saved addresses yet, so every send waits. </>}
                Everything else waits {wait(view.delay)}, and either key can stop it. Nothing needs you right now.
              </p>
            </>
          )}
          </div>
          <div className="lk-cover">
            <Disclosure title="What does Protected cover?">
              <div className="lk-cover-cols">
                <div className="yes"><h4>Covers</h4><ul>{COVERS.map((t) => <li key={t}>{t}</li>)}</ul></div>
                <div className="no"><h4>Does not cover</h4><ul>{NOT_COVERS.map((t) => <li key={t}>{t}</li>)}</ul></div>
              </div>
            </Disclosure>
          </div>
        </div>
      </div>
      </AutoHeight>
    </Card>
  );
}

// ---------------------------------------------------------- one waiting item
/** The pieces every view of a waiting item needs, built once from the chain data. */
function useAbout(a: ActionRow) {
  const { view, meta, known, names, now } = useV();
  const k = kindOf(a);
  const cfg = k === "change" ? describeConfig(a.data, rulesNow(view), meta) : undefined;
  const head = describeAction(a, meta, rulesNow(view));
  const isNew = k !== "change" && !known.some((x) => same(x, a.to));
  const saved = view.recipients.some((r) => same(r.address, a.to) && r.activeAt <= now);
  // the vault holds a send to an address that imitates one it knows; it names the original in LookalikeHeld
  const twin = a.held ? (view.activity.find((i) => i.name === "LookalikeHeld" && i.args?.id === a.id)?.args.twin as string | undefined) ?? "" : undefined;
  const started = startedBy(a, view);
  // in agent mode the owner key is the AI agent, so anything the owner started is the agent's request
  const fromAgent = view.agent && !!started && same(started.by, view.owner);
  return { k, cfg, head, isNew, saved, twin, name: names.get(a.to), started, t: meta(a.token), fromAgent };
}

function FullAddress({ a }: { a: ActionRow }) {
  const [shown, setShown] = useState(false);
  const { name } = useAbout(a);
  return (
    <>
      <button type="button" className="lk-linkbtn" aria-expanded={shown} onClick={() => setShown(!shown)}>{shown ? "Hide the full address" : "See the full address"}</button>
      {shown && (
        <div className="lk-fulladdr">
          <GroupedAddress address={a.to} />
          {name && <small>Name saved in this browser: {name}</small>}
        </div>
      )}
    </>
  );
}

function WaitingCard({ a, left, onStop }: { a: ActionRow; left: boolean; onStop: () => void }) {
  const { view, role, now, busy, run, write } = useV();
  const { k, cfg, head, isNew, twin, t, name, fromAgent } = useAbout(a);
  const remaining = a.eta - now;
  const ready = remaining <= 0 && !a.held;
  const keys = role === "owner" || role === "guardian";
  const who = role === "owner" ? "You (the owner) or the guardian" : role === "guardian" ? "You (the guardian) or the owner" : "Either key: the owner or the guardian";
  const why = k === "send" ? (isNew ? " This address is not saved, so it waits." : " It is over the daily limit or a rule, so it waits.") : k === "change" ? " Setting changes always wait." : " Approvals outside the fast rules wait.";
  const end = when(a.eta + GRACE);

  return (
    <Card tone={ready ? "safe" : "wait"}>
      <div className="lk-wc">
        <div className="lk-ringrow">
          <LiveRing eta={a.eta} total={view.delay} size={96} />
          <div className="lk-ringtx">
            <span className="lk-badges"><Badge tone={ready ? "safe" : "wait"} icon={ready ? "check" : "clock"}>{ready ? "Ready to run" : "Held by the latch"}</Badge>{fromAgent && <AgentBadge />}</span>
            <b>{a.held ? "Waits for the guardian" : ready ? "Can run now" : `Runs at ${clockAt(a.eta, now)}`}</b>
            <span>{a.held ? "Either key can cancel it. Only the guardian can release it." : ready ? "The wait is over. Either key can still cancel it." : <Live>{(n) => `In ${span(a.eta - n)}. Either key can cancel it before then.`}</Live>}</span>
          </div>
        </div>
        {k === "change"
          ? <h3 className="lk-wc-head">{cfg?.old && cfg.next ? cfg.title : head}</h3>
          : (
            <h3 className="lk-wc-head lk-wc-flow">
              <span className="lk-wc-amt"><TokenAvatar symbol={t?.symbol} size={26} />{k === "send" ? "Send" : "Let spend up to"} {amountText(a.amount, t)}</span>
              <span className="lk-wc-arrow" aria-hidden="true">→</span><span className="lk-sr"> to </span>
              <span className="lk-wc-to"><Identicon address={a.to} size={24} /><span className="mono">{short(a.to)}</span>{name && <small>{name}</small>}</span>
              {k === "approval" && <small className="lk-wc-for">for {wait(Number(a.duration))}</small>}
            </h3>
          )}
        {k === "send" && <Fiat amount={a.amount} symbol={t?.symbol} decimals={t?.decimals} />}
        {a.held && <Held twin={twin} />}
        {fromAgent && <AgentAsked guardian={role === "guardian"} />}
        {cfg?.old && cfg.next && <p className="lk-sub"><b>{cfg.old}</b> → <b>{cfg.next}</b>{cfg.loosens ? " This gives a thief more room." : ""}</p>}
        {k !== "change" && <FullAddress a={a} />}
        <Disclosure title="Details">
        <dl className="lk-facts">
          <div><dt>Where the money is</dt><dd>{WORDS[k].still}</dd></div>
          <div><dt>Who can stop it</dt><dd>{who}, until it runs.</dd></div>
          {a.held ? <div><dt>When it runs</dt><dd><b>Not until the guardian releases it.</b> The wait alone is not enough for a look-alike address.</dd></div> :
          <div><dt>When it runs</dt><dd><b>{ready ? "Now" : clockAt(a.eta, now)}</b>{ready ? "" : <Live>{(n) => `, in ${span(a.eta - n)}.`}</Live>}{why}{view.frozen ? " The vault is frozen, so it cannot run until both keys unfreeze." : ""}</dd></div>}
          <div><dt>If nobody acts</dt><dd>{a.held ? `It never runs. After ${end} it lapses and ${WORDS[k].lapse}.` : <>{ready ? "Anyone can finish it now" : `After ${clockAt(a.eta, now)} anyone can finish it`}, for 7 days (until {end}). After that it lapses and {WORDS[k].lapse}.</>}</dd></div>
        </dl>
        </Disclosure>
        {left && <p className="lk-left-note">You chose to leave this one. That approved nothing. It still runs unless a key stops it.</p>}
        <div className="lk-actions">
          {keys && <Button variant="danger" size="sm" icon="x" disabled={busy} onClick={onStop}>{role === "owner" ? "Cancel it" : WORDS[k].stop}</Button>}
          {ready && !view.frozen && <Button variant="secondary" size="sm" icon="send" disabled={busy} onClick={() => run("Run", write("execute", [a.id]))}>Run it now</Button>}
          {a.held && role === "guardian" && <Button variant="ghost" size="sm" disabled={busy} onClick={() => run("Release", write("release", [a.id]))}>I checked the full address: release it</Button>}
        </div>
      </div>
    </Card>
  );
}

/** A send to an address that imitates one the vault knows: the shape of address poisoning. */
function Held({ twin }: { twin?: string }) {
  const { explorer } = useV();
  return (
    <div className="lk-held" role="alert">
      <Badge tone="danger" icon="warn">Look-alike address</Badge>
      <p>
        This address starts and ends like {twin ? <AddressTag address={twin} explorer={explorer} /> : "an address this vault knows"}, but the middle is different.
        That is how address poisoning works. It will not run on its own, even after the wait: only the guardian can release it.
      </p>
    </div>
  );
}

// ------------------------------------------------------------ balance hero
/** A wallet-style action: a round icon with its name under it. `name` is the full spoken name when the label is short. */
function RoundAction({ icon, label, name, tone, disabled, onClick }: { icon: IconName; label: string; name?: string; tone?: "primary" | "danger"; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" className={"lk-act" + (tone ? ` lk-act-${tone}` : "")} aria-label={name} disabled={disabled} onClick={onClick}>
      <span className="lk-act-ic"><Icon name={icon} size={20} /></span>
      <span className="lk-act-l">{label}</span>
    </button>
  );
}

/** Today's fast lane for one token: how much can still leave right away. */
function FastLane({ i, compact }: { i: TokenInfo; compact?: boolean }) {
  if (i.cap === 0n) return <p className="lk-lane-t">No fast lane. Every send waits.</p>;
  const used = i.cap > i.remaining ? i.cap - i.remaining : 0n;
  const leftPct = Math.max(0, Math.min(100, Number((i.remaining * 1000n) / i.cap) / 10));
  return (
    <div className="lk-lane">
      <div className="lk-lane-t">
        <span><b>{amountText(i.remaining, i)}</b> left today in the fast lane, of {amountText(i.cap, i)}</span>
        {/* the contract's day is timestamp / 86400, so it turns over at midnight UTC */}
        {!compact && <span className="lk-lane-r">{amountText(used, i)} used · resets in <Live>{(n) => span(86400 - (n % 86400))}</Live> (midnight UTC)</span>}
      </div>
      <div className="lk-meter lk-meter-lane" role="img" aria-label={`Today's fast lane: ${amountText(used, i)} used, ${amountText(i.remaining, i)} left`}><i style={{ width: `${leftPct}%` }} /></div>
    </div>
  );
}

/** The first thing on Overview, like every wallet: what the vault holds, today's fast lane, and the main actions. */
function Balance({ waiting, actions }: { waiting: ActionRow[]; actions: ReactNode }) {
  const { view, chainId } = useV();
  const main = view.tokens[NATIVE];
  const others = Object.entries(view.tokens).filter(([t]) => t !== NATIVE);
  const heldOf = (tok: string) => waiting.filter((a) => a.kind === 0 && same(a.token, tok)).reduce((s, a) => s + a.amount, 0n);
  const heldMain = heldOf(NATIVE);
  return (
    // always a dark panel, like the live vault card on the home page
    <section className="lk-card lk-bal lk-dark" aria-label="Money in the vault">
      <div className="lk-bal-in">
        <div className="lk-bal-top">
          <span className="lk-eyebrow lk-bal-tag"><i className="lk-live" aria-hidden="true" />Money in the vault</span>
          <NetworkBadge chainId={chainId} />
        </div>
        <span className="lk-sub lk-owns"><Identicon address={view.owner} size={14} />{view.agent ? <>An AI agent ({short(view.owner)}) holds the owner key</> : <>{short(view.owner)} owns it</>}</span>
        {main && (
          <div className="lk-bal-main">
            <TokenAvatar symbol={main.symbol} size={44} />
            <div className="lk-bal-amt">
              <b>{amountText(main.balance, main).replace(/ \S+$/, "")} <small>{main.symbol}</small></b>
              <span className="lk-bal-sub"><Fiat amount={main.balance} symbol={main.symbol} decimals={main.decimals} testNote /></span>
            </div>
          </div>
        )}
        {main && <FastLane i={main} />}
        {heldMain > 0n && main && <p className="lk-held-note">{amountText(heldMain, main)} of this is held for a waiting send. It is still in the vault.</p>}
        {others.length > 0 && (
          <ul className="lk-bal-list" aria-label="Other tokens">
            {others.map(([tok, i]) => {
              const held = heldOf(tok);
              return (
                <li key={tok}>
                  <TokenAvatar symbol={i.symbol} size={28} />
                  <div className="lk-bal-row">
                    <div className="lk-bal-rowtop"><b>{amountText(i.balance, i)}</b><code title={tok}>{short(tok)}</code></div>
                    <FastLane i={i} compact />
                    {held > 0n && <p className="lk-held-note">{amountText(held, i)} of this is held for a waiting send.</p>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {actions}
      </div>
    </section>
  );
}

// ---------------------------------------------- guardian: "was it you?"
function GuardianScreen({ a, onStop, onFreeze, onLeave, onRelease }: { a: ActionRow; onStop: () => void; onFreeze: () => void; onLeave: () => void; onRelease: () => void }) {
  const { view, now, busy, account, explorer } = useV();
  const { k, cfg, isNew, saved, name, started, t, twin, fromAgent } = useAbout(a);
  const remaining = a.eta - now;
  const ready = remaining <= 0 && !a.held;
  const by = started ? `${keyName(started.by, view)}${account && same(started.by, account) ? " (you)" : ""}` : undefined;

  return (
    <div className="lk-gwrap">
      <Card tone={ready ? "safe" : "wait"}>
        <div className="lk-gcard">
          <h2>{fromAgent ? `Your AI agent asked for this. ${WORDS[k].a} is waiting.` : `${WORDS[k].a} is waiting. Was it you?`}</h2>
          {a.held && <Held twin={twin} />}
          {fromAgent && <AgentAsked guardian />}
          <div className="lk-ringrow">
            <LiveRing eta={a.eta} total={view.delay} size={88} />
            <div className="lk-ringtx">
              <Badge tone={ready ? "safe" : "wait"} icon={ready ? "check" : "clock"}>{ready ? "Ready to run" : "Held by the latch"}</Badge>
              <b>{a.held ? "Waits for the guardian" : ready ? "Can run now" : `Runs at ${clockAt(a.eta, now)}`}</b>
            </div>
          </div>
          <dl className="lk-facts">
            {k === "send" && <div><dt>Amount</dt><dd><b>{amountText(a.amount, t)}</b> <Fiat amount={a.amount} symbol={t?.symbol} decimals={t?.decimals} /></dd></div>}
            {k === "approval" && <>
              <div><dt>Lets this spend</dt><dd><b>up to {amountText(a.amount, t)}</b>, for {wait(Number(a.duration))}</dd></div>
            </>}
            {k === "change" && <div><dt>Change</dt><dd><b>{cfg?.title}</b>{cfg?.old && cfg.next ? <>: {cfg.old} → {cfg.next}</> : null}{cfg?.loosens ? " (gives a thief more room)" : ""}</dd></div>}
            {k !== "change" && (
              <div>
                <dt>{k === "send" ? "To" : "App or address"}</dt>
                <dd>
                  <span className="lk-tagline">
                    <AddressTag address={a.to} explorer={explorer} />
                    {isNew ? <Badge tone="wait" icon="warn">New address</Badge> : saved ? <Badge tone="safe" icon="check">Saved address</Badge> : <Badge icon="check">Sent to before</Badge>}
                    {name && <span className="lk-sub">{name}</span>}
                  </span>
                  <FullAddress a={a} />
                </dd>
              </div>
            )}
            <div><dt>Started by</dt><dd>{fromAgent ? <><AgentBadge /> {started?.time ? clockAt(started.time, now) : ""}</> : by ? <>{by}{started?.time ? `, ${clockAt(started.time, now)}` : ""}</> : "Not shown here. Check Activity."}</dd></div>
            <div><dt>Runs in</dt><dd>{a.held ? <b>Not until the guardian releases it</b> : ready ? <b>Now</b> : <><b><Live>{(n) => clock(a.eta - n)}</Live></b>, at {clockAt(a.eta, now)}</>}</dd></div>
            <div><dt>Money is</dt><dd>{k === "send" ? "Still in the vault" : WORDS[k].still}</dd></div>
          </dl>
          <p className="lk-sub">If this was not you or the owner, stop it. Stopping is safe: {WORDS[k].lapse}, and the owner can start it again if it was real.</p>
        </div>
      </Card>
      <div className="lk-gbar">
        <div className="lk-gbar-row">
          <Button variant="danger" icon="x" disabled={busy} onClick={onStop}>{WORDS[k].stop}</Button>
          <Button variant="secondary" icon="snow" disabled={busy} onClick={onFreeze}>Freeze everything</Button>
        </div>
        {a.held
          ? <Button variant="ghost" disabled={busy} onClick={onRelease}>I checked the full address: release it</Button>
          : <Button variant="ghost" onClick={onLeave}>It was me, leave it</Button>}
      </div>
    </div>
  );
}

