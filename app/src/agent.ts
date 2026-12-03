// Agent mode: the owner key is held by an AI agent and a human holds the guardian key.
// This file turns the vault's events into the agent's own feed: what the agent asked for, and what the
// vault did with each request (paid at once, made it wait, held a look-alike), then what the guardian did.
// No React here, so it can be tested.
import type { IconName } from "./ui/icons";
import type { Tone } from "./ui/components";
import type { ActivityItem, View } from "./types";
import { amountText, describeConfig, rulesNow, wait, when, type TokenMeta } from "./words";

const GRACE = 7 * 86400; // the contract's GRACE: a waiting item can still run for 7 days after its wait
const same = (x?: string, y?: string) => !!x && !!y && x.toLowerCase() === y.toLowerCase();
const tx = (key: string) => key.split("-")[0];

/** When agent mode was turned on, from the history the app read. Undefined when the vault is not in agent mode,
 *  or when the switch is older than the history read (then `known` is false). */
export interface AgentSince { known: boolean; block?: bigint; time?: number; tx?: string; by?: string }

export function agentSince(view: View): AgentSince | undefined {
  if (!view.agent) return undefined;
  // newest first: the first AgentModeSet(true) seen is the switch that is in force now
  const on = view.activity.find((e) => e.name === "AgentModeSet" && e.args?.on);
  return on ? { known: true, block: on.block, time: on.time, tx: tx(on.key), by: on.args.by } : { known: false };
}

/** True when this event was done by the agent: the owner key, after agent mode was turned on, and not the vault's
 *  own setup (the constructor emits its saved addresses "by" the owner in the same transaction that turns agent mode on). */
export function byAgent(view: View, e: ActivityItem, since = agentSince(view)): boolean {
  if (!since) return false;
  if (since.known && (e.block < (since.block ?? 0n) || tx(e.key) === since.tx)) return false;
  // after a change of owner, only the current owner is the agent
  const ownerChange = view.activity.find((x) => x.name === "OwnerSet");
  if (ownerChange && e.block < ownerChange.block) return false;
  if (e.name === "Sent") return true; // only the owner can send; a send that ran from the queue is not a "Sent" row of its own here
  return same(e.args?.by, view.owner);
}

export interface FeedStep { icon: IconName; tone?: "safe" | "danger" | "wait" | "guard"; text: string }
export interface FeedItem {
  key: string; time?: number;
  title: string;                                    // what the agent did or asked for
  verdict: { text: string; tone: Tone; icon: IconName }; // what the vault did with it, the moment it was asked
  why?: string;                                     // one line on why the vault did that
  trail: FeedStep[];                                // what happened next (the guardian cancelled it, it ran)
  token?: string; amount?: bigint;
  outcome: "paid" | "waiting" | "held" | "cancelled" | "ran" | "lapsed" | "saved" | "other";
  open?: bigint;                                    // a waiting item that is still open, so the row can point to it
}

export interface FeedCtx {
  view: View; now: number;
  meta: (t: string) => TokenMeta | undefined;
  label: (a: string) => string;   // a saved name, or the short address
  at: (t: number) => string;      // a time, short when it is today
}

/** The agent's requests, newest first, each with what the vault did. Built only from events the app already read. */
export function agentFeed({ view, now, meta, label, at }: FeedCtx): FeedItem[] {
  const since = agentSince(view);
  if (!since) return [];
  const evs = view.activity;
  const who = (by?: string) => (same(by, view.guardian) ? "the guardian" : same(by, view.owner) ? "the agent" : "someone");
  const ranTx = new Set(evs.filter((e) => e.name === "Executed").map((e) => tx(e.key)));
  const ofId = (name: string, id: unknown) => evs.find((e) => e.name === name && String(e.args?.id) === String(id));
  const savedTwin = new Map(evs.filter((e) => e.name === "LookalikeSaved").map((e) => [tx(e.key), e.args.twin as string]));
  const items: FeedItem[] = [];

  for (const e of evs) {
    if (!byAgent(view, e, since)) continue;
    const a = e.args ?? {};
    const base = { key: e.key, time: e.time };
    switch (e.name) {
      case "Sent": {
        if (ranTx.has(tx(e.key))) break; // a waiting send that ran: it is shown on its own request
        const t = meta(a.token);
        items.push({ ...base, title: `Paid ${amountText(a.amount, t)} to ${label(a.to)}`, verdict: { text: "Instant", tone: "safe", icon: "check" },
          why: "A saved address, inside today's limit.", trail: [], token: t?.symbol, amount: a.amount, outcome: "paid" });
        break;
      }
      case "Queued": {
        const kind = Number(a.kind);
        const act = view.actions.find((x) => x.id === a.id);
        const t = meta(a.token);
        const held = ofId("LookalikeHeld", a.id);
        const twin = held?.args?.twin as string | undefined;
        let title = "Asked to change a vault setting";
        if (kind === 0) title = `Asked to send ${amountText(a.amount, t)} to ${label(a.to)}`;
        else if (kind === 1) title = `Asked to let ${label(a.to)} spend up to ${amountText(a.amount, t)}`;
        else if (act) title = `Asked to ${lower(describeConfig(act.data, rulesNow(view), meta).title)}`;
        const verdict: FeedItem["verdict"] = held
          ? { text: `Held: look-alike${twin ? ` of ${label(twin)}` : ""}`, tone: "danger", icon: "warn" }
          : { text: `Waits ${wait(view.delay)}`, tone: "wait", icon: "clock" };
        // saved by the agent but not usable yet when it asked: the usual case for a new supplier
        const notReady = evs.some((x) => x.name === "RecipientAdded" && same(x.args?.to, a.to) && x.block <= e.block && Number(x.args.activeAt) > (e.time ?? 0));
        const why = held
          ? `It starts and ends like ${twin ? label(twin) : "an address this vault knows"}, but the middle is different. Only the guardian can release it.`
          : kind === 1 ? "Approvals asked by an AI agent always wait."
          : kind === 2 ? "Setting changes always wait, so the guardian can stop them."
          : notReady ? "The address was only just saved and is not usable yet, so it waits and either key can stop it."
          : "Not a saved address, or over today's limit, so it waits and either key can stop it.";
        const trail: FeedStep[] = [];
        const released = ofId("Released", a.id);
        if (released) trail.push({ icon: "shield", tone: "guard", text: `Released by the guardian${released.time ? ", " + at(released.time) : ""}` });
        const cancelled = ofId("Cancelled", a.id);
        const ran = ofId("Executed", a.id);
        let outcome: FeedItem["outcome"] = held ? "held" : "waiting";
        if (cancelled || (!ran && act?.cancelled)) {
          outcome = "cancelled";
          trail.push({ icon: "x", tone: "danger", text: `Cancelled by ${who(cancelled?.args.by)}${cancelled?.time ? ", " + at(cancelled.time) : ""}. ${kind === 0 ? "Nothing left the vault." : "Nothing changed."}` });
        } else if (ran || act?.done) {
          outcome = "ran";
          trail.push({ icon: "check", tone: "safe", text: `Ran after the wait${ran?.time ? ", " + at(ran.time) : ""}` });
        } else if (act && now > act.eta + GRACE) {
          outcome = "lapsed";
          trail.push({ icon: "x", tone: "danger", text: "Ran out of time. It never ran." });
        } else if (act?.held) {
          trail.push({ icon: "warn", tone: "danger", text: "Waiting for the guardian. It will not run on its own." });
        } else if (act) {
          trail.push({ icon: "clock", tone: "wait", text: now < act.eta ? `Can run ${at(act.eta)} unless a key stops it` : "The wait is over. It can run now unless a key stops it." });
        }
        const open = act && !act.done && !act.cancelled && now <= act.eta + GRACE ? act.id : undefined;
        items.push({ ...base, title, verdict, why, trail, token: kind < 2 ? t?.symbol : undefined, amount: kind < 2 ? a.amount : undefined, outcome, open });
        break;
      }
      case "RecipientAdded": {
        const twin = savedTwin.get(tx(e.key));
        const ready = Number(a.activeAt) <= now;
        items.push({ ...base, title: `Saved a new address: ${label(a.to)}`,
          verdict: twin ? { text: "Look-alike saved", tone: "danger", icon: "warn" } : ready ? { text: "Usable now", tone: "safe", icon: "check" } : { text: `Usable after ${wait(view.delay)}`, tone: "wait", icon: "clock" },
          why: twin ? `It looks like ${label(twin)}. Sends to it never go fast: each one waits for the guardian.` : `A new address only works for fast sends after the wait${ready ? "" : `, from ${when(Number(a.activeAt))}`}. The guardian can remove it.`,
          trail: [], outcome: "saved" });
        break;
      }
      case "Frozen":
        items.push({ ...base, title: "Froze the vault", verdict: { text: "Frozen", tone: "danger", icon: "snow" }, why: "Nothing moves until both keys agree to unfreeze.", trail: [], outcome: "other" });
        break;
      case "UnfreezeRequested":
        items.push({ ...base, title: "Asked to unfreeze", verdict: { text: "Needs the guardian too", tone: "guard", icon: "shield" }, why: "The agent cannot unfreeze alone.", trail: [], outcome: "other" });
        break;
      case "RecipientRemoved":
        items.push({ ...base, title: `Removed ${label(a.to)} from the saved addresses`, verdict: { text: "Done", tone: "neutral", icon: "check" }, trail: [], outcome: "other" });
        break;
      case "ApprovalRevoked":
        items.push({ ...base, title: `Ended the approval for ${label(a.spender)}`, verdict: { text: "Done", tone: "neutral", icon: "check" }, trail: [], outcome: "other" });
        break;
    }
  }
  return items;
}

const lower = (s: string) => (s ? s[0].toLowerCase() + s.slice(1) : s);

/** Counts for the header of the Agent view. */
export function agentTotals(feed: FeedItem[]) {
  const n = (o: FeedItem["outcome"]) => feed.filter((f) => f.outcome === o).length;
  return { paid: n("paid"), waiting: n("waiting"), held: n("held"), stopped: n("cancelled") };
}
