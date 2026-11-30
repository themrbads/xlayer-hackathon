import { Badge, Button, Card, HoldRing, List, Row, Stat, EmptyState } from "../ui/components";
import { Icon } from "../ui/icons";
import { useV } from "../ctx";
import { amountText, describeAction, short, wait, when, NATIVE } from "../words";
import type { ActionRow } from "../types";

const GRACE = 7 * 24 * 3600;
const open = (a: ActionRow, now: number) => !a.done && !a.cancelled && now <= a.eta + GRACE;

export function Home() {
  const { view, role, now, busy, run, write, meta, go } = useV();
  const waiting = view.actions.filter((a) => open(a, now));
  const keys = role === "owner" || role === "guardian";
  const native = view.tokens[NATIVE];
  const fastFor = view.recipients.filter((r) => r.activeAt <= now).length;

  return (
    <div className="lk-stack">
      {/* the answer first: is the money safe right now? */}
      {view.frozen ? (
        <Card tone="danger" className="lk-hero">
          <div className="lk-hero-in">
            <span className="lk-hero-ic bad"><Icon name="snow" size={30} /></span>
            <div className="lk-hero-tx">
              <h2>Frozen</h2>
              <p>Nothing can be sent, approved or run. Both keys must agree to unfreeze.</p>
              <div className="lk-hero-meta">
                <Badge tone={view.ownerUnfreeze ? "safe" : "neutral"} icon={view.ownerUnfreeze ? "check" : "clock"}>Owner {view.ownerUnfreeze ? "agreed" : "has not agreed"}</Badge>
                <Badge tone={view.guardianUnfreeze ? "safe" : "neutral"} icon={view.guardianUnfreeze ? "check" : "clock"}>Guardian {view.guardianUnfreeze ? "agreed" : "has not agreed"}</Badge>
              </div>
            </div>
            {keys && <Button variant="secondary" icon="unlock" disabled={busy || (role === "owner" ? view.ownerUnfreeze : view.guardianUnfreeze)} onClick={() => run("Unfreeze request", write("requestUnfreeze", []))}>Agree to unfreeze</Button>}
          </div>
        </Card>
      ) : (
        <Card tone="safe" className="lk-hero">
          <div className="lk-hero-in">
            <span className="lk-hero-ic"><Icon name="lock" size={30} /></span>
            <div className="lk-hero-tx">
              <h2>Protected</h2>
              <p>
                {fastFor > 0
                  ? <>Money leaves fast only to {fastFor} saved {fastFor === 1 ? "address" : "addresses"}, up to a daily limit. </>
                  : <>No saved addresses yet, so every send waits. </>}
                Everything else waits {wait(view.delay)}, and either key can stop it.
              </p>
            </div>
          </div>
        </Card>
      )}

      {waiting.length > 0 && (
        <section className="lk-stack" aria-label="Waiting">
          <h2 className="lk-h2">Waiting <Badge tone="wait">{waiting.length}</Badge></h2>
          {waiting.map((a) => {
            const remaining = a.eta - now;
            const ready = remaining <= 0;
            return (
              <Card key={String(a.id)} tone={ready ? "safe" : "wait"}>
                <div className="lk-wait">
                  <HoldRing remaining={remaining} total={view.delay} size={112} />
                  <div className="lk-wait-tx">
                    <Badge tone={ready ? "safe" : "wait"} icon={ready ? "check" : "clock"}>{ready ? "Ready to run" : "Held by the latch"}</Badge>
                    <p className="lk-wait-what">{describeAction(a, meta)}</p>
                    <p className="lk-sub">{ready ? "The wait is over. Anyone can run it now, and either key can still cancel it." : `It can run ${when(a.eta)}. Either key can cancel it before then.`}</p>
                    <div className="lk-actions">
                      {keys && <Button variant="danger" size="sm" icon="x" disabled={busy} onClick={() => run("Cancel", write("cancel", [a.id]))}>Cancel it</Button>}
                      {ready && !view.frozen && <Button variant="secondary" size="sm" icon="send" disabled={busy} onClick={() => run("Run", write("execute", [a.id]))}>Run it now</Button>}
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
        </section>
      )}

      <Card title="Money in the vault" aside={native && <span className="lk-sub">{view.owner && short(view.owner)} owns it</span>}>
        <div className="lk-assets">
          {Object.entries(view.tokens).map(([t, i]) => {
            const spent = i.cap > 0n ? Number(((i.cap - i.remaining) * 1000n) / i.cap) / 10 : 100;
            return (
              <div key={t} className="lk-asset">
                <Stat label={i.symbol} value={amountText(i.balance, i).replace(/ \S+$/, "")} sub={t !== NATIVE ? short(t) : "native coin"} />
                <div className="lk-asset-lim">
                  <div className="lk-meter" role="img" aria-label={`${spent}% of today's limit used`}><i style={{ width: `${Math.min(100, spent)}%` }} /></div>
                  <span className="lk-sub">{i.cap === 0n ? "No fast lane. Every send waits." : <>{amountText(i.remaining, i)} left of today's {amountText(i.cap, i)}</>}</span>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {keys && !view.frozen && (
        <div className="lk-quick">
          {role === "owner" && <Button icon="send" onClick={() => go("send")}>Send</Button>}
          {role === "owner" && <Button variant="secondary" icon="key" onClick={() => go("approvals")}>Let an app spend</Button>}
          <Button variant="danger" icon="snow" disabled={busy} onClick={() => run("Freeze", write("freeze", []))}>Freeze everything</Button>
        </div>
      )}
      {waiting.length === 0 && !view.frozen && (
        <Card><EmptyState icon="clock" title="Nothing is waiting">When a send is not to a saved address, or is over the daily limit, it shows up here with a countdown.</EmptyState></Card>
      )}
      <List>{null}</List>
    </div>
  );
}
export { Row };
