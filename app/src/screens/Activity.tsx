import { useState, type ReactNode } from "react";
import { Badge, Button, Card, EmptyState, type Tone } from "../ui/components";
import { Icon, type IconName } from "../ui/icons";
import { useV } from "../ctx";
import { amountText, describeConfig, rulesNow, short, wait, when } from "../words";
import { timeOfDay } from "../ui/format";
import type { ActivityItem } from "../types";
import "./records.css";

type Group = "money" | "waiting" | "rules";
type Filter = "all" | Group | "guardian";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "Everything" }, { id: "money", label: "Money" }, { id: "waiting", label: "Waiting" }, { id: "rules", label: "Rules" }, { id: "guardian", label: "Guardian" },
];
const GRACE = 7 * 86400; // how long a held action can still run after its time (the contract's GRACE)
const MONEY = new Set(["Sent", "Deposited", "ApprovalSet", "ApprovalRevoked"]);
const RULES = new Set(["RecipientAdded", "RecipientRemoved", "DelaySet", "DailyCapSet", "GuardianSet", "OwnerSet"]);

interface Step { icon: IconName; tone?: "safe" | "danger" | "wait"; text: string }
interface Entry {
  key: string; time?: number; groups: Group[]; byGuardian: boolean;
  icon: IconName; tone: Tone; title: string; by?: string; detail?: string; diff?: [string | undefined, string]; trail?: Step[];
}

const txHash = (key: string) => key.split("-")[0];

export function Activity() {
  const { view, meta, explorer, names, now } = useV();
  const [filter, setFilter] = useState<Filter>("all");
  const label = (a: string) => names.get(a) ?? short(a);
  const isGuardian = (a?: string) => !!a && a.toLowerCase() === view.guardian.toLowerCase();
  const evs = view.activity;
  const sameDay = (t: number) => new Date(t * 1000).toDateString() === new Date(now * 1000).toDateString();
  const at = (t: number) => (sameDay(t) ? timeOfDay(t) : when(t));

  // A held action has up to three events (held, then cancelled or run). They join on the action id.
  const ends = new Map<string, ActivityItem>();
  const queued = new Set<string>();
  const ranTx = new Set<string>();
  for (const e of evs) {
    if (e.name === "Queued") queued.add(String(e.args.id));
    if (e.name === "Cancelled" || e.name === "Executed") ends.set(String(e.args.id), e);
    if (e.name === "Executed") ranTx.add(txHash(e.key));
  }
  // the older value of the same setting, further down this list (newest first). Never guessed: no earlier event, no old value.
  const before = (i: number, same: (e: ActivityItem) => boolean) => evs.slice(i + 1).find((e) => e.name === evs[i].name && same(e));

  const entries: Entry[] = [];
  evs.forEach((e, i) => {
    const a = e.args;
    const base = { key: e.key, time: e.time, byGuardian: isGuardian(a.by) };
    const put = (x: Omit<Entry, "key" | "time" | "byGuardian" | "groups"> & { groups?: Group[] }) =>
      entries.push({ ...base, groups: x.groups ?? (MONEY.has(e.name) ? ["money"] : RULES.has(e.name) ? ["rules"] : []), ...x });
    switch (e.name) {
      case "Queued": {
        const end = ends.get(String(a.id));
        const act = view.actions.find((x) => x.id === a.id);
        const eta = Number(a.eta);
        const kind = Number(a.kind);
        let title = "Change a vault setting";
        let diff: Entry["diff"];
        if (kind === 0) title = `Send ${amountText(a.amount, meta(a.token))} to ${label(a.to)}`;
        else if (kind === 1) title = `Let ${label(a.to)} spend up to ${amountText(a.amount, meta(a.token))}`;
        else if (act) {
          const c = describeConfig(act.data, rulesNow(view), meta);
          title = c.title;
          // once it has run, "now" is the new value, so the old one is no longer known
          if (!act.done && !act.cancelled && c.next) diff = [c.old, c.next];
        }
        const steps: Step[] = [{ icon: "clock", text: "Held" }];
        let outcome: "ran" | "cancelled" | "open" = "open";
        if (end?.name === "Cancelled" || (!end && act?.cancelled)) {
          outcome = "cancelled";
          const who = end ? (isGuardian(end.args.by) ? " by the guardian" : end.args.by?.toLowerCase() === view.owner.toLowerCase() ? " by the owner" : "") : "";
          steps.push({ icon: "x", tone: "danger", text: `Cancelled${who}${end?.time ? ", " + at(end.time) : ""}` });
        } else if (end?.name === "Executed" || (!end && act?.done)) {
          outcome = "ran";
          steps.push({ icon: "check", tone: "safe", text: `Ran${end?.time ? ", " + at(end.time) : ""}` });
        } else if (now < eta) steps.push({ icon: "clock", tone: "wait", text: `Still waiting, can run ${at(eta)}` });
        else if (now < eta + GRACE) steps.push({ icon: "clock", tone: "wait", text: "Wait is over, ready to run" });
        else steps.push({ icon: "x", tone: "danger", text: "Ran out of time, never ran" });
        const groups: Group[] = ["waiting", ...(outcome === "ran" && kind < 2 ? ["money" as Group] : []), ...(kind === 2 ? ["rules" as Group] : [])];
        entries.push({
          ...base, groups, byGuardian: base.byGuardian || isGuardian(end?.args.by),
          icon: outcome === "cancelled" ? "x" : outcome === "ran" ? "check" : "clock", tone: outcome === "cancelled" ? "danger" : outcome === "ran" ? "safe" : "wait",
          title, by: a.by, diff, trail: steps,
        });
        return;
      }
      case "Executed": case "Cancelled":
        if (queued.has(String(a.id))) return; // shown in the trail of its held row
        return put({ groups: ["waiting"], icon: e.name === "Executed" ? "check" : "x", tone: e.name === "Executed" ? "safe" : "danger", title: e.name === "Executed" ? "A held action ran" : "A held action was cancelled", by: a.by });
      case "Sent":
        if (ranTx.has(txHash(e.key))) return; // the same thing is in the trail of the held row
        return put({ icon: "send", tone: "neutral", title: `Sent ${amountText(a.amount, meta(a.token))} to ${label(a.to)}`, by: view.owner });
      case "Deposited": return put({ icon: "plus", tone: "safe", title: `Received ${amountText(a.amount, meta("0x0000000000000000000000000000000000000000"))}`, detail: `from ${short(a.from)}` });
      case "Frozen": return put({ groups: [], icon: "snow", tone: "danger", title: "Vault frozen", detail: "Nothing can move until both keys unfreeze it.", by: a.by });
      case "UnfreezeRequested": return put({ groups: [], icon: "unlock", tone: "wait", title: "Asked to unfreeze", detail: "Both keys have to ask before it unfreezes.", by: a.by });
      case "Unfrozen": return put({ groups: [], icon: "unlock", tone: "safe", title: "Vault unfrozen" });
      case "RecipientAdded": return put({ icon: "user", tone: "guard", title: `Saved address ${label(a.to)}`, detail: `Fast sends there start ${when(Number(a.activeAt))}.`, by: a.by });
      case "RecipientRemoved": return put({ icon: "trash", tone: "neutral", title: `Removed address ${label(a.to)}`, by: a.by });
      case "ApprovalSet": {
        if (ranTx.has(txHash(e.key))) return;
        return put({ icon: "key", tone: "guard", title: `Let ${label(a.spender)} spend ${amountText(a.amount, meta(a.token))}`, detail: `Until ${when(Number(a.expiry))}.`, by: view.owner });
      }
      case "ApprovalRevoked": return put({ icon: "key", tone: "neutral", title: `Approval for ${label(a.spender)} ended`, by: a.by });
      case "DelaySet": {
        const old = before(i, () => true);
        return put({ icon: "clock", tone: "wait", title: old ? "Wait time changed" : `Wait time set to ${wait(Number(a.delay))}`, diff: old ? [wait(Number(old.args.delay)), wait(Number(a.delay))] : undefined });
      }
      case "DailyCapSet": {
        const t = meta(a.token);
        const old = before(i, (x) => x.args.token.toLowerCase() === a.token.toLowerCase());
        return put({ icon: "lock", tone: "wait", title: old ? `Daily limit for ${t?.symbol ?? "a token"} changed` : `Daily limit for ${t?.symbol ?? "a token"} set to ${amountText(a.cap, t)}`, diff: old ? [amountText(old.args.cap, t), amountText(a.cap, t)] : undefined });
      }
      case "GuardianSet": {
        const old = before(i, () => true);
        return put({ icon: "shield", tone: "guard", title: old ? "Guardian changed" : `Guardian set to ${short(a.guardian)}`, diff: old ? [short(old.args.guardian), short(a.guardian)] : undefined });
      }
      case "OwnerSet": {
        const old = before(i, () => true);
        return put({ icon: "key", tone: "guard", title: old ? "Owner changed" : `Owner set to ${short(a.owner)}`, diff: old ? [short(old.args.owner), short(a.owner)] : undefined });
      }
      default: return put({ groups: [], icon: "info", tone: "neutral", title: e.name });
    }
  });

  const count = (f: Filter) => entries.filter((e) => pass(e, f)).length;
  const shown = entries.filter((e) => pass(e, filter));

  // headings by day, using the chain's clock so "Today" matches the times shown
  const dayOf = (t?: number) => {
    if (t === undefined) return "Earlier";
    const d = new Date(t * 1000), n = new Date(now * 1000);
    const same = (x: Date, y: Date) => x.toDateString() === y.toDateString();
    if (same(d, n)) return "Today";
    if (same(d, new Date(n.getTime() - 86400000))) return "Yesterday";
    return d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: d.getFullYear() === n.getFullYear() ? undefined : "numeric" });
  };
  const days: { day: string; rows: Entry[] }[] = [];
  for (const e of shown) {
    const day = dayOf(e.time);
    const last = days[days.length - 1];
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
          ) : days.map((d) => (
            <section key={d.day} aria-label={d.day}>
              <h3 className="lk-day">{d.day}</h3>
              <ul className="lk-list">{d.rows.map((e) => <Event key={e.key} e={e} owner={view.owner} guardian={view.guardian} explorer={explorer} />)}</ul>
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

function Event({ e, owner, guardian, explorer }: { e: Entry; owner: string; guardian: string; explorer: string }): ReactNode {
  return (
    <li className="lk-ev">
      <span className={`lk-row-ic lk-tone-${e.tone}`}><Icon name={e.icon} size={18} /></span>
      <div className="lk-ev-tx">
        <div className="lk-ev-t"><span>{e.title}</span>{e.by && <Who by={e.by} owner={owner} guardian={guardian} />}</div>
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
        <div className="lk-ev-f">
          <span>{e.time ? when(e.time) : "Time not loaded"}</span>
          <a className="lk-proof" href={`${explorer}/tx/${txHash(e.key)}`} target="_blank" rel="noreferrer" aria-label={`Proof: see "${e.title}" on the block explorer`}>Proof <Icon name="external" size={13} /></a>
        </div>
      </div>
    </li>
  );
}
