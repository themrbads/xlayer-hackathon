// Agent mode, made visible: who holds the owner key, what the agent can and cannot do, and a feed of what the
// agent asked for with what the vault did about each request. Display only: no AI runs in the browser.
import { Badge, Card, EmptyState, TokenAvatar } from "../ui/components";
import { Icon } from "../ui/icons";
import { useV } from "../ctx";
import { amountText, NATIVE, short, wait, when } from "../words";
import { span, timeOfDay } from "../ui/format";
import { agentFeed, agentSince, agentTotals, type FeedItem } from "../agent";
import "./records.css";
import "./agent.css";

/** The small "AI agent" tag, for rows and cards the agent started. */
export function AgentBadge() {
  return <span className="lk-badge lk-badge-agent"><Icon name="bot" size={13} />AI agent</span>;
}

/** "The agent asked for this": context on a waiting card the agent started. */
export function AgentAsked({ guardian }: { guardian?: boolean }) {
  return (
    <p className="lk-agent-asked">
      <Icon name="bot" size={16} />
      <span><b>The AI agent asked for this.</b> {guardian ? "If you did not expect it, stop it. The agent cannot release or run it on its own." : "The agent holds the owner key; the guardian can stop it."}</span>
    </p>
  );
}

export function Agent() {
  const { view, now, meta, names, explorer, account, go } = useV();
  const label = (a: string) => names.get(a) ?? short(a);
  const sameDay = (t: number) => new Date(t * 1000).toDateString() === new Date(now * 1000).toDateString();
  const at = (t: number) => (sameDay(t) ? timeOfDay(t) : when(t));
  const since = agentSince(view);
  const feed = agentFeed({ view, now, meta, label, at });
  const totals = agentTotals(feed);
  const okb = view.tokens[NATIVE];
  const you = (a: string) => !!account && a.toLowerCase() === account.toLowerCase();
  const link = /^https:/.test(explorer) ? explorer : undefined;

  if (!view.agent) {
    return <Card><EmptyState icon="user" title="A person holds the owner key">This vault is not in agent mode. When an AI agent holds the owner key, what it asks for shows here.</EmptyState></Card>;
  }

  return (
    <div className="lk-stack lk-agent">
      <section className="lk-card lk-agent-hero" aria-label="Agent mode">
        <div className="lk-agent-head">
          <span className="lk-agent-ic"><Icon name="bot" size={26} /></span>
          <div className="lk-agent-who">
            <span className="lk-eyebrow lk-agent-tag"><i className="lk-live" aria-hidden="true" />Agent mode is on</span>
            <h2>An AI agent holds the owner key</h2>
            <p className="lk-agent-keys">
              <span><Icon name="bot" size={14} />Agent <a className="mono" href={link ? `${link}/address/${view.owner}` : undefined} target="_blank" rel="noreferrer" title={view.owner}>{short(view.owner)}</a>{you(view.owner) && " (this wallet)"}</span>
              <span><Icon name="shield" size={14} />Guardian (a person) <a className="mono" href={link ? `${link}/address/${view.guardian}` : undefined} target="_blank" rel="noreferrer" title={view.guardian}>{short(view.guardian)}</a>{you(view.guardian) && " (you)"}</span>
            </p>
            <p className="lk-sub lk-agent-since">
              {since?.known
                ? <>On since block <span className="mono">#{String(since.block)}</span>{since.time ? <>, {at(since.time)}</> : null}</>
                : "On since before the history shown here"}
            </p>
          </div>
        </div>
        <dl className="lk-agent-stats" aria-label="What the agent asked for">
          <div className="safe"><dt>Paid at once</dt><dd>{totals.paid}</dd></div>
          <div className="wait"><dt>Waiting</dt><dd>{totals.waiting}</dd></div>
          <div className="danger"><dt>Held look-alikes</dt><dd>{totals.held}</dd></div>
          <div><dt>Stopped</dt><dd>{totals.stopped}</dd></div>
        </dl>
      </section>

      <Card title="What the agent asked for" aside={<span className="lk-sub">newest first</span>}>
        {feed.length === 0
          ? <EmptyState icon="list" title="Nothing yet">When the agent sends, saves an address or asks for a change, it shows here with what the vault did.</EmptyState>
          : <ul className="lk-feed">{feed.map((f) => <FeedRow key={f.key} f={f} now={now} onOpen={() => go("home")} />)}</ul>}
      </Card>

      <Card title="What the agent can and cannot do">
        <div className="lk-agent-rules">
          <ul className="lk-can">
            <li className="y"><Icon name="check" size={15} /><span><b>Pay saved addresses at once,</b> up to {okb ? amountText(okb.cap, okb) : "the daily limit"} a day{okb ? ` (${amountText(okb.remaining, okb)} left today)` : ""}.</span></li>
            <li className="y"><Icon name="check" size={15} /><span><b>Ask for anything else.</b> It waits {wait(view.delay)}, and either key can cancel it.</span></li>
            <li className="y"><Icon name="check" size={15} /><span><b>Save a new address.</b> It only works for fast sends after {wait(view.delay)}.</span></li>
            <li className="y"><Icon name="check" size={15} /><span><b>Cancel a waiting item, or freeze the vault.</b></span></li>
          </ul>
          <ul className="lk-can">
            <li className="n"><Icon name="x" size={15} /><span><b>Send to a look-alike address.</b> The vault holds it until the guardian releases it.</span></li>
            <li className="n"><Icon name="x" size={15} /><span><b>Let an app spend without waiting.</b> Every approval the agent asks for waits.</span></li>
            <li className="n"><Icon name="x" size={15} /><span><b>Change the guardian, raise a limit or turn agent mode off at once.</b> Those wait {wait(view.delay)} too, and the guardian can stop them.</span></li>
            <li className="n"><Icon name="x" size={15} /><span><b>Unfreeze alone.</b> Both keys must ask.</span></li>
          </ul>
        </div>
        <p className="lk-sub lk-agent-note">The vault checks every request itself, whatever the agent was told. A waiting item still runs after its wait if nobody stops it, so the guardian should keep alerts on.</p>
      </Card>
    </div>
  );
}

function FeedRow({ f, now, onOpen }: { f: FeedItem; now: number; onOpen: () => void }) {
  return (
    <li className={`lk-feed-row o-${f.outcome}`}>
      <span className={`lk-row-ic lk-tone-${f.verdict.tone}`}>
        <Icon name={f.verdict.icon} size={18} />
        {f.token && <TokenAvatar symbol={f.token} size={16} className="lk-ev-tok" />}
      </span>
      <div className="lk-feed-tx">
        <div className="lk-feed-t"><b>{f.title}</b></div>
        <div className="lk-feed-v">
          <Badge tone={f.verdict.tone} icon={f.verdict.icon}>{f.verdict.text}</Badge>
          {f.time !== undefined && <span className="lk-feed-ago">{span(Math.max(0, now - f.time))} ago</span>}
        </div>
        {f.why && <div className="lk-feed-why">{f.why}</div>}
        {f.trail.length > 0 && (
          <ol className="lk-trail" aria-label="What happened next">
            {f.trail.map((s, i) => <li key={i} className={`${s.tone ? "t-" + s.tone : ""}${i === f.trail.length - 1 ? " end" : ""}`}><span className="lk-step"><Icon name={s.icon} size={13} />{s.text}</span></li>)}
          </ol>
        )}
        {f.open !== undefined && <button type="button" className="lk-proof lk-ev-go" onClick={onOpen}>{f.outcome === "held" ? "Review it on Overview" : `See waiting item #${String(f.open)}`} <Icon name="chevron" size={13} /></button>}
      </div>
    </li>
  );
}
