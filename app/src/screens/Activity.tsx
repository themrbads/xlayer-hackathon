import { useState, type ReactNode } from "react";
import { Badge, Button, Card, EmptyState, TokenAvatar } from "../ui/components";
import { Icon } from "../ui/icons";
import { AgentBadge } from "./Agent";
import { useV } from "../ctx";
import { short, when } from "../words";
import { span, timeOfDay } from "../ui/format";
import { activityEntries, txHash, type Entry, type Group } from "../activity";
import "./records.css";

type Filter = "all" | Group | "guardian";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "Everything" }, { id: "money", label: "Money" }, { id: "waiting", label: "Waiting" }, { id: "rules", label: "Rules" }, { id: "guardian", label: "Guardian" },
];

export function Activity() {
  const { view, vault, meta, explorer, names, now, go } = useV();
  const [filter, setFilter] = useState<Filter>("all");
  const label = (a: string) => names.get(a) ?? short(a);
  const evs = view.activity;
  const sameDay = (t: number) => new Date(t * 1000).toDateString() === new Date(now * 1000).toDateString();
  const at = (t: number) => (sameDay(t) ? timeOfDay(t) : when(t));
  const entries = activityEntries({ view, vault, now, meta, label, at });

  const count = (f: Filter) => entries.filter((e) => pass(e, f)).length;
  const shown = entries.filter((e) => pass(e, filter));

  // headings by day, using the chain's clock so "Today" matches the times shown
  const dayOf = (t?: number) => {
    if (t === undefined) return undefined;
    const d = new Date(t * 1000), n = new Date(now * 1000);
    const same = (x: Date, y: Date) => x.toDateString() === y.toDateString();
    if (same(d, n)) return "Today";
    if (same(d, new Date(n.getTime() - 86400000))) return "Yesterday";
    return d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: d.getFullYear() === n.getFullYear() ? undefined : "numeric" });
  };
  const days: { day: string; rows: Entry[] }[] = [];
  // an event whose time is still loading stays under the heading above it, so nothing regroups when the times arrive
  for (const e of shown) {
    const last = days[days.length - 1];
    const day = dayOf(e.time) ?? last?.day ?? "Recent";
    if (last && last.day === day) last.rows.push(e); else days.push({ day, rows: [e] });
  }

  return (
    <Card title="Recent activity">
      {evs.length === 0 ? <EmptyState icon="list" title="Nothing yet">Things that happen in this vault will be listed here.</EmptyState> : (
        <>
          <div className="lk-filters" role="group" aria-label="Show">
            {FILTERS.map((f) => (
              <button type="button" key={f.id} className="lk-pill" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{f.label}{f.id !== "all" && <small>{count(f.id)}</small>}</button>
            ))}
          </div>
          {shown.length === 0 ? (
            <EmptyState icon="list" title="Nothing here yet" action={<Button variant="secondary" onClick={() => setFilter("all")}>Show everything</Button>}>
              Rule changes and guardian actions show up here when they happen.
            </EmptyState>
          ) : days.map((d, i) => (
            <section key={i} aria-label={d.day}>
              <h3 className="lk-day">{d.day}</h3>
              <ul className="lk-list">{d.rows.map((e) => <Event key={e.key} e={e} owner={view.owner} guardian={view.guardian} explorer={explorer} now={now} onOpen={() => go("home")} />)}</ul>
            </section>
          ))}
        </>
      )}
    </Card>
  );
}

function pass(e: Entry, f: Filter) {
  return f === "all" ? true : f === "guardian" ? e.byGuardian : e.groups.includes(f);
}

function Who({ by, owner, guardian }: { by: string; owner: string; guardian: string }) {
  const is = (a: string) => by.toLowerCase() === a.toLowerCase();
  if (is(owner)) return <Badge icon="key">Owner</Badge>;
  if (is(guardian)) return <Badge tone="guard" icon="shield">Guardian</Badge>;
  return <Badge>{short(by)}</Badge>;
}

function Event({ e, owner, guardian, explorer, now, onOpen }: { e: Entry; owner: string; guardian: string; explorer: string; now: number; onOpen: () => void }): ReactNode {
  return (
    <li className="lk-ev">
      <span className={`lk-row-ic lk-ev-ic lk-tone-${e.tone}`}>
        <Icon name={e.icon} size={18} />
        {e.token && <TokenAvatar symbol={e.token} size={16} className="lk-ev-tok" />}
      </span>
      <div className="lk-ev-tx">
        <div className="lk-ev-t">{e.method && <span className={`lk-method lk-method-${e.tone}`}>{e.method}</span>}<span>{e.title}</span>{e.agent ? <AgentBadge /> : e.by && <Who by={e.by} owner={owner} guardian={guardian} />}</div>
        {e.diff && (
          <div className="lk-diff">
            {e.diff[0] ? <><span><span className="lk-sr">from </span>{e.diff[0]}</span><span aria-hidden>→</span><span className="lk-sr">to</span></> : <span className="lk-sr">to</span>}
            <b>{e.diff[1]}</b>
          </div>
        )}
        {e.detail && <div className="lk-ev-m">{e.detail}</div>}
        {e.trail && (
          <ol className="lk-trail" aria-label="What happened to it">
            {e.trail.map((s, i) => <li key={i} className={`${s.tone ? "t-" + s.tone : ""}${i === e.trail!.length - 1 ? " end" : ""}`}><span className="lk-step"><Icon name={s.icon} size={13} />{s.text}</span></li>)}
          </ol>
        )}
        {e.open !== undefined && <button type="button" className="lk-proof lk-ev-go" onClick={onOpen}>See waiting item #{String(e.open)} <Icon name="chevron" size={13} /></button>}
      </div>
      {/* explorer-style right column: how long ago (the full date and time under it), and the transaction */}
      <div className="lk-ev-f">
        <span key={e.time ? "t" : "n"} className={e.time ? "lk-swap lk-ev-when" : "lk-later lk-ev-when"}>
          {e.time ? <><span className="lk-ev-ago" title={when(e.time)}>{span(Math.max(0, now - e.time))} ago</span><span className="lk-ev-at">{when(e.time)}</span></> : "Time not loaded"}
        </span>
        <a className="lk-proof" href={`${explorer}/tx/${txHash(e.key)}`} target="_blank" rel="noreferrer" aria-label={`Proof: see "${e.title}" on the block explorer`}><span className="lk-hash">{txHash(e.key).slice(0, 8)}…</span> Proof <Icon name="external" size={13} /></a>
      </div>
    </li>
  );
}

