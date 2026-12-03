// Turns the vault's events into plain rows for the Activity list. No React here, so it can be tested.
// Every event gets a sentence, an icon, a tone and the filter chips it belongs to. An event this file
// does not know still gets readable words ("Some new event"), never its raw code name.
import type { IconName } from "./ui/icons";
import type { Tone } from "./ui/components";
import type { ActivityItem, View } from "./types";
import { amountText, describeConfig, rulesNow, short, wait, when, NATIVE, type TokenMeta } from "./words";
import { agentSince, byAgent } from "./agent";

export type Group = "money" | "waiting" | "rules";
export interface Step { icon: IconName; tone?: "safe" | "danger" | "wait"; text: string }
export interface Entry {
  key: string; time?: number; groups: Group[]; byGuardian: boolean;
  agent?: boolean;  // done by the AI agent that holds the owner key (agent mode only)
  icon: IconName; tone: Tone; title: string; by?: string; detail?: string; diff?: [string | undefined, string]; trail?: Step[];
  token?: string;   // symbol of the token the row is about, for the small token picture
  open?: bigint;    // id of a waiting item this row is about, still open, so the row can point to it
  method?: string;  // one or two words for the explorer-style pill on the row: "Send", "Cancel", "Approve"
}

/** The short name of what each event did, for the pill on its row (like a block explorer's "Method"). */
const METHOD: Record<string, string> = {
  Executed: "Run", Cancelled: "Cancel", Sent: "Send", Deposited: "Receive", Frozen: "Freeze", UnfreezeRequested: "Unfreeze",
  Unfrozen: "Unfreeze", RecipientAdded: "Save", RecipientRemoved: "Remove", ApprovalSet: "Approve", ApprovalRevoked: "Revoke",
  DelaySet: "Set wait", DailyCapSet: "Set limit", GuardianSet: "Guardian", OwnerSet: "Owner", LookalikeHeld: "Hold",
  LookalikeSaved: "Save", Released: "Release", AgentModeSet: "Agent mode",
};

const GRACE = 7 * 86400; // how long a held action can still run after its time (the contract's GRACE)
const MONEY = new Set(["Sent", "Deposited", "ApprovalSet", "ApprovalRevoked"]);
const RULES = new Set(["RecipientAdded", "RecipientRemoved", "DelaySet", "DailyCapSet", "GuardianSet", "OwnerSet", "LookalikeSaved", "AgentModeSet"]);

/** "LookalikeHeld" -> "Lookalike held". For events this file has no words for yet. */
export function humanize(name: string): string {
  const words = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").replace(/[_-]+/g, " ").trim().toLowerCase();
  return words ? words[0].toUpperCase() + words.slice(1) : "Something happened";
}

export const txHash = (key: string) => key.split("-")[0];

export interface Ctx {
  view: View; vault: string; now: number;
  meta: (t: string) => TokenMeta | undefined;
  label: (a: string) => string;          // a saved name, or the short address
  at: (t: number) => string;             // a time, short when it is today
}

export function activityEntries({ view, vault, now, meta, label, at }: Ctx): Entry[] {
  const same = (x?: string, y?: string) => !!x && !!y && x.toLowerCase() === y.toLowerCase();
  const isGuardian = (a?: string) => same(a, view.guardian);
  const evs = view.activity;
  const openId = (id: unknown) => {
    const act = view.actions.find((x) => x.id === id);
    return act && !act.done && !act.cancelled && now <= act.eta + GRACE ? act.id : undefined;
  };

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
  const before = (i: number, match: (e: ActivityItem) => boolean) => evs.slice(i + 1).find((e) => e.name === evs[i].name && match(e));

  const since = agentSince(view);
  const entries: Entry[] = [];
  evs.forEach((e, i) => {
    const a = e.args ?? {};
    const base = { key: e.key, time: e.time, byGuardian: isGuardian(a.by), ...(since && byAgent(view, e, since) ? { agent: true } : {}) };
    const put = (x: Omit<Entry, "key" | "time" | "byGuardian" | "groups" | "agent"> & { groups?: Group[] }) =>
      entries.push({ ...base, groups: x.groups ?? (MONEY.has(e.name) ? ["money"] : RULES.has(e.name) ? ["rules"] : []), method: METHOD[e.name] ?? "Event", ...x });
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
          const who = end ? (isGuardian(end.args.by) ? " by the guardian" : same(end.args.by, view.owner) ? " by the owner" : "") : "";
          steps.push({ icon: "x", tone: "danger", text: `Cancelled${who}${end?.time ? ", " + at(end.time) : ""}` });
        } else if (end?.name === "Executed" || (!end && act?.done)) {
          outcome = "ran";
          steps.push({ icon: "check", tone: "safe", text: `Ran${end?.time ? ", " + at(end.time) : ""}` });
        } else if (act?.held) steps.push({ icon: "warn", tone: "danger", text: "Look-alike: waits for the guardian" });
        else if (now < eta) steps.push({ icon: "clock", tone: "wait", text: `Still waiting, can run ${at(eta)}` });
        else if (now < eta + GRACE) steps.push({ icon: "clock", tone: "wait", text: "Wait is over, ready to run" });
        else steps.push({ icon: "x", tone: "danger", text: "Ran out of time, never ran" });
        const groups: Group[] = ["waiting", ...(outcome === "ran" && kind < 2 ? ["money" as Group] : []), ...(kind === 2 ? ["rules" as Group] : [])];
        entries.push({
          ...base, groups, byGuardian: base.byGuardian || isGuardian(end?.args.by),
          icon: outcome === "cancelled" ? "x" : outcome === "ran" ? "check" : "clock", tone: outcome === "cancelled" ? "danger" : outcome === "ran" ? "safe" : "wait",
          title, by: a.by, diff, trail: steps, token: kind < 2 ? meta(a.token)?.symbol : undefined, method: kind === 0 ? "Send" : kind === 1 ? "Approve" : "Change",
        });
        return;
      }
      case "Executed": case "Cancelled":
        if (queued.has(String(a.id))) return; // shown in the trail of its held row
        return put({ groups: ["waiting"], icon: e.name === "Executed" ? "check" : "x", tone: e.name === "Executed" ? "safe" : "danger", title: e.name === "Executed" ? "A held action ran" : "A held action was cancelled", by: a.by });
      case "Sent":
        if (ranTx.has(txHash(e.key))) return; // the same thing is in the trail of the held row
        return put({ icon: "send", tone: "neutral", title: `Sent ${amountText(a.amount, meta(a.token))} to ${label(a.to)}`, by: view.owner, token: meta(a.token)?.symbol });
      case "Deposited": return put({ icon: "plus", tone: "safe", title: `Received ${amountText(a.amount, meta(NATIVE))}`, detail: `from ${short(a.from)}`, token: meta(NATIVE)?.symbol });
      case "Frozen": return put({ groups: [], icon: "snow", tone: "danger", title: "Vault frozen", detail: "Nothing can move until both keys unfreeze it.", by: a.by });
      case "UnfreezeRequested": return put({ groups: [], icon: "unlock", tone: "wait", title: "Asked to unfreeze", detail: "Both keys have to ask before it unfreezes.", by: a.by });
      case "Unfrozen": return put({ groups: [], icon: "unlock", tone: "safe", title: "Vault unfrozen" });
      case "RecipientAdded": return put({ icon: "user", tone: "guard", title: `Saved address ${label(a.to)}`, detail: `Fast sends there start ${when(Number(a.activeAt))}.`, by: a.by });
      case "RecipientRemoved": return put({ icon: "trash", tone: "neutral", title: `Removed address ${label(a.to)}`, by: a.by });
      case "ApprovalSet": {
        if (ranTx.has(txHash(e.key))) return;
        return put({ icon: "key", tone: "guard", title: `Let ${label(a.spender)} spend ${amountText(a.amount, meta(a.token))}`, detail: `Until ${when(Number(a.expiry))}.`, by: view.owner, token: meta(a.token)?.symbol });
      }
      case "ApprovalRevoked": return put({ icon: "key", tone: "neutral", title: `Approval for ${label(a.spender)} ended`, by: a.by, token: meta(a.token)?.symbol });
      case "DelaySet": {
        const old = before(i, () => true);
        return put({ icon: "clock", tone: "wait", title: old ? "Wait time changed" : `Wait time set to ${wait(Number(a.delay))}`, diff: old ? [wait(Number(old.args.delay)), wait(Number(a.delay))] : undefined });
      }
      case "DailyCapSet": {
        const t = meta(a.token);
        const old = before(i, (x) => same(x.args.token, a.token));
        return put({ icon: "lock", tone: "wait", title: old ? `Daily limit for ${t?.symbol ?? "a token"} changed` : `Daily limit for ${t?.symbol ?? "a token"} set to ${amountText(a.cap, t)}`, diff: old ? [amountText(old.args.cap, t), amountText(a.cap, t)] : undefined, token: t?.symbol });
      }
      case "GuardianSet": {
        const old = before(i, () => true);
        return put({ icon: "shield", tone: "guard", title: old ? "Guardian changed" : `Guardian set to ${short(a.guardian)}`, diff: old ? [short(old.args.guardian), short(a.guardian)] : undefined });
      }
      case "OwnerSet": {
        const old = before(i, () => true);
        return put({ icon: "key", tone: "guard", title: old ? "Owner changed" : `Owner set to ${short(a.owner)}`, diff: old ? [short(old.args.owner), short(a.owner)] : undefined });
      }
      // version 2: the look-alike hold, the guardian's release, agent mode
      case "LookalikeHeld": {
        const id = openId(a.id);
        return put({
          groups: ["waiting"], icon: "warn", tone: "danger", title: "Look-alike address held for the guardian",
          detail: `${a.to ? label(a.to) : "This address"} looks like ${a.twin ? label(a.twin) : "one this vault knows"}, an address this vault knows. Waiting item #${String(a.id)} will not run until the guardian checks the full address and releases it.`,
          open: id,
        });
      }
      case "LookalikeSaved":
        return put({
          icon: "warn", tone: "danger", title: "A look-alike address was saved",
          detail: `${a.to ? label(a.to) : "This address"} looks like ${a.twin ? label(a.twin) : "one this vault knows"}. Sends to it never go fast: each one waits for the guardian.`,
        });
      case "Released": {
        const id = openId(a.id);
        return put({ groups: ["waiting"], icon: "shield", tone: "guard", title: "Guardian released a held send", detail: `Waiting item #${String(a.id)} can now run after its wait, like any other.`, by: a.by, open: id });
      }
      case "AgentModeSet": {
        const self = same(a.by, vault); // turned off through a change that waited, so the vault itself made the call
        return put({
          icon: "shield", tone: "guard", title: a.on ? "Agent mode turned on" : "Agent mode turned off",
          detail: a.on ? "The owner key is treated as an AI agent: every approval waits, so either key can stop it." : "Approvals to saved addresses can go fast again.",
          by: self ? undefined : a.by,
        });
      }
      default: return put({ groups: [], icon: "info", tone: "neutral", title: humanize(e.name) });
    }
  });
  return entries;
}
