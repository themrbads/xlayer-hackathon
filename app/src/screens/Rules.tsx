import { useState } from "react";
import { Badge, Button, Card, Modal, AddressChip, Disclosure, Row, List, Banner, HoldRing, useToast } from "../ui/components";
import { Icon } from "../ui/icons";
import { Qr } from "../ui/Qr";
import { useV } from "../ctx";
import { describeConfig, rulesNow, wait, when } from "../words";
import { Verify } from "./Verify";
import "./records.css";

const GRACE = 7 * 86400;

const OWNER_CAN = ["Put money in, send, save addresses", "Let apps spend with a limit", "Ask for rule changes (they wait first)", "Cancel anything held, and freeze the vault"];
const OWNER_CANNOT = ["Unfreeze alone, both keys must ask", "Skip the wait on new addresses or big sends"];
const GUARD_CAN = ["Cancel anything held", "Freeze the vault", "Remove a saved address or end an approval", "Stop a rule change before it runs"];
const GUARD_CANNOT = ["Send money", "Save addresses or let apps spend", "Unfreeze alone, both keys must ask"];

function Can({ yes, no }: { yes: string[]; no: string[] }) {
  return (
    <ul className="lk-can">
      {yes.map((t) => <li key={t} className="y"><Icon name="check" size={15} /><span><b>Can:</b> {t}</span></li>)}
      {no.map((t) => <li key={t} className="n"><Icon name="x" size={15} /><span><b>Cannot:</b> {t}</span></li>)}
    </ul>
  );
}

export function Rules() {
  const { vault, view, role, account, explorer, invite, now, meta, run, write, busy } = useV();
  const toast = useToast();
  const [share, setShare] = useState(false);
  const [qr, setQr] = useState(false);
  const you = (a: string) => !!account && a.toLowerCase() === account.toLowerCase();
  const copy = () => { navigator.clipboard?.writeText(invite).then(() => toast("safe", "Link copied.")).catch(() => toast("danger", "Could not copy. Select the link and copy it by hand.")); };
  const keys = role === "owner" || role === "guardian";
  const waiting = view.actions.filter((a) => a.kind === 2 && !a.done && !a.cancelled);
  const askedBy = (id: bigint) => {
    const q = view.activity.find((e) => e.name === "Queued" && e.args.id === id)?.args.by as string | undefined;
    if (!q) return null;
    return q.toLowerCase() === view.owner.toLowerCase() ? "the owner" : q.toLowerCase() === view.guardian.toLowerCase() ? "the guardian" : null;
  };

  return (
    <div className="lk-stack">
      {waiting.length > 0 && (
        <Card title="Changes waiting" aside={<Badge tone="wait" icon="clock">{waiting.length}</Badge>}>
          {waiting.map((a) => {
            const c = describeConfig(a.data, rulesNow(view), meta);
            const left = a.eta - now;
            const expired = now > a.eta + GRACE;
            const by = askedBy(a.id);
            return (
              <div className="lk-change" key={String(a.id)}>
                <div className="lk-change-top">
                  {!expired && <HoldRing remaining={left} total={view.delay} at={a.eta} size={96} caption="until it runs" />}
                  <div className="lk-change-tx">
                    <b>{c.title}</b>
                    {c.next && (
                      <div className="lk-diff-big">
                        {c.old ? <><span><span className="lk-sr">from </span>{c.old}</span><span aria-hidden>→</span><span className="lk-sr">to</span></> : <span className="lk-sr">to</span>}
                        <b>{c.next}</b>
                      </div>
                    )}
                    <div className="lk-actions">
                      {c.loosens && <Badge tone="danger" icon="warn">Loosens the rules</Badge>}
                      {by && <span className="lk-sub">Asked by {by}</span>}
                    </div>
                    <div className="lk-change-note">
                      {expired ? "This change ran out of time and can no longer run."
                        : left > 0 ? `Runs at ${when(a.eta)}. The rule in force now stays until then, so nothing is loosened early.`
                        : "The wait is over. Anyone can complete it now, or either key can still stop it."}
                    </div>
                  </div>
                </div>
                {!expired && (keys
                  ? <div><Button variant="danger" icon="x" disabled={busy} onClick={() => run("Stop", write("cancel", [a.id]), { done: "Change stopped." })}>Stop this change</Button></div>
                  : <span className="lk-sub">Only the owner or the guardian key can stop it.</span>)}
              </div>
            );
          })}
        </Card>
      )}

      <Card title="The two keys">
        <div className="lk-keys">
          <section className={"lk-key" + (you(view.owner) ? " mine" : "")} aria-label="Owner key">
            <div className="lk-key-head"><Icon name="key" size={20} /><h3>Owner</h3>{you(view.owner) && <Badge tone="guard">You</Badge>}</div>
            <p className="lk-key-where">Lives in the wallet that created the vault, usually on your computer.</p>
            <AddressChip address={view.owner} explorer={explorer} />
            <Can yes={OWNER_CAN} no={OWNER_CANNOT} />
          </section>
          <section className={"lk-key guard" + (you(view.guardian) ? " mine" : "")} aria-label="Guardian key">
            <div className="lk-key-head"><Icon name="phone" size={20} /><h3>Guardian</h3>{you(view.guardian) && <Badge tone="guard">You</Badge>}</div>
            <p className="lk-key-where">Lives in a second wallet, ideally on a phone, so one stolen device cannot hold both keys.</p>
            <AddressChip address={view.guardian} explorer={explorer} />
            <Can yes={GUARD_CAN} no={GUARD_CANNOT} />
          </section>
        </div>
        <div className="lk-actions" style={{ marginTop: 14 }}><Button variant="secondary" icon="link" onClick={() => setShare(true)}>Invite the guardian</Button></div>
      </Card>

      <Card title="The rules, in plain words">
        <List>
          <Row icon="user" tone="safe" title="Saved addresses are fast" meta={`A new saved address only starts working after ${wait(view.delay)}.`} />
          <Row icon="clock" tone="wait" title={`Everything else waits ${wait(view.delay)}`} meta="Either key can cancel while it waits. After the wait, anyone can complete it, for 7 days." />
          <Row icon="key" tone="guard" title="Approvals are capped and expire" meta="Unlimited approvals are refused." />
          <Row icon="snow" tone="danger" title="Either key freezes. Both unfreeze." meta="While frozen nothing can move." />
          <Row icon="lock" tone="neutral" title="Raising a limit waits too" meta="So a thief with one key cannot loosen the rules first." />
        </List>
      </Card>
      <Card title="Details">
        <List>
          <Row icon="shield" title="Vault address" right={<AddressChip address={vault} explorer={explorer} />} />
          <Row icon="info" title="Optional extra rule" meta={view.policy ? "In use. It is asked before every fast send." : "Not used by this vault."}
            right={view.policy ? <AddressChip address={view.policy.processor} explorer={explorer} label={`circuit ${view.policy.circuit}`} /> : <Badge>Off</Badge>} />
        </List>
        <div style={{ marginTop: 12 }}>
          <Disclosure title="What is an extra rule?">
            An optional rule from a TapeOut circuit on X Layer can add one more limit to fast sends. It can only make the vault stricter, never looser. {view.policy ? "This vault uses one." : "Not used by this vault."}
          </Disclosure>
        </div>
      </Card>
      <Card title={view.policy ? "Check the extra rule yourself" : "The extra rule"} aside={view.policy ? <Badge tone="guard" icon="eye">TapeOut circuit</Badge> : undefined}>
        <Verify />
      </Card>
      {role === "visitor" && <Banner tone="neutral">You are viewing this vault without a key.</Banner>}

      <Modal open={share} onClose={() => setShare(false)} title="Invite the guardian">
        <div className="lk-invite">
          <p>Send this link to the person who holds the guardian key. Only send it to them.</p>
          <code className="lk-linkbox">{invite}</code>
          <div className="lk-invite-act">
            <Button icon="copy" onClick={copy}>Copy link</Button>
            <Button variant="secondary" icon="qr" aria-expanded={qr} onClick={() => setQr((v) => !v)}>{qr ? "Hide QR" : "Show QR"}</Button>
            <a className="lk-sub" href={`https://t.me/share/url?url=${encodeURIComponent(invite)}`} target="_blank" rel="noreferrer">Share it on Telegram</a>
          </div>
          {qr && <div className="lk-invite-qr"><Qr text={invite} size={220} label="QR code of the guardian link" /><span className="lk-sub">Scan it with the phone that holds the guardian wallet.</span></div>}
          <div>
            <h4>What to expect</h4>
            <ol className="lk-expect">
              <li>The guardian opens the link in the <b>phone wallet's own browser</b>, so the wallet is already there.</li>
              <li>They connect the wallet.</li>
              <li>They see <b>"You are the guardian here"</b>, and can cancel held actions or freeze the vault.</li>
            </ol>
          </div>
        </div>
      </Modal>
    </div>
  );
}
