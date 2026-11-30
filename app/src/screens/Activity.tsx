import { Card, EmptyState, List, Row, type Tone } from "../ui/components";
import type { IconName } from "../ui/icons";
import { useV } from "../ctx";
import { amountText, short, when } from "../words";
import type { ActivityItem } from "../types";

export function Activity() {
  const { view, meta } = useV();
  const text = (e: ActivityItem): { icon: IconName; tone: Tone; title: string } => {
    const a = e.args;
    switch (e.name) {
      case "Sent": return { icon: "send", tone: "neutral", title: `Sent ${amountText(a.amount, meta(a.token))} to ${short(a.to)}` };
      case "Queued": return { icon: "clock", tone: "wait", title: a.kind === 0 ? `Held ${amountText(a.amount, meta(a.token))} to ${short(a.to)}` : a.kind === 1 ? "Held an approval" : "Held a setting change" };
      case "Executed": return { icon: "check", tone: "safe", title: "A held action ran" };
      case "Cancelled": return { icon: "x", tone: "danger", title: "A held action was cancelled" };
      case "Frozen": return { icon: "snow", tone: "danger", title: "Vault frozen" };
      case "Unfrozen": return { icon: "unlock", tone: "safe", title: "Vault unfrozen" };
      case "RecipientAdded": return { icon: "user", tone: "guard", title: `Saved address ${short(a.to)}` };
      case "RecipientRemoved": return { icon: "trash", tone: "neutral", title: `Removed address ${short(a.to)}` };
      case "ApprovalSet": return { icon: "key", tone: "guard", title: `Let ${short(a.spender)} spend ${amountText(a.amount, meta(a.token))}` };
      case "ApprovalRevoked": return { icon: "key", tone: "neutral", title: `Approval for ${short(a.spender)} ended` };
      case "Deposited": return { icon: "plus", tone: "safe", title: `Received ${amountText(a.amount, meta("0x0000000000000000000000000000000000000000"))}` };
      default: return { icon: "info", tone: "neutral", title: e.name };
    }
  };
  return (
    <Card title="Recent activity">
      {view.activity.length === 0 ? <EmptyState icon="list" title="Nothing yet">Things that happen in this vault will be listed here.</EmptyState> : (
        <List>{view.activity.map((e) => { const t = text(e); return <Row key={e.key} icon={t.icon} tone={t.tone} title={t.title} meta={e.time ? when(e.time) : `block ${e.block}`} />; })}</List>
      )}
    </Card>
  );
}
