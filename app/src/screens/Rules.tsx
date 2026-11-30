import { useState } from "react";
import { Badge, Banner, Button, Card, Modal, AddressChip, Disclosure, Row, List } from "../ui/components";
import { useV } from "../ctx";
import { wait } from "../words";
import { useToast } from "../ui/components";

export function Rules() {
  const { vault, view, role, account, explorer, fromBlock, chainId } = useV();
  const toast = useToast();
  const [share, setShare] = useState(false);
  const link = `${location.origin}${location.pathname}?v=${vault}&b=${fromBlock}&n=${chainId}`;
  const you = (a: string) => !!account && a.toLowerCase() === account.toLowerCase();
  const copy = () => { navigator.clipboard?.writeText(link).then(() => toast("safe", "Link copied.")).catch(() => toast("danger", "Could not copy. Select the link and copy it by hand.")); };
  return (
    <div className="lk-stack">
      <Card title="The two keys">
        <List>
          <Row icon="key" tone="neutral" title="Owner" meta="Puts money in, sends, saves addresses, asks for changes." right={<AddressChip address={view.owner} explorer={explorer} you={you(view.owner)} />} />
          <Row icon="phone" tone="guard" title="Guardian" meta="Cancels anything held and freezes the vault. Cannot send." right={<AddressChip address={view.guardian} explorer={explorer} you={you(view.guardian)} />} />
        </List>
        <div className="lk-actions" style={{ marginTop: 12 }}><Button variant="secondary" icon="link" onClick={() => setShare(true)}>Invite the guardian</Button></div>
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
          <Row icon="info" title="TapeOut circuit rule" meta={view.policy ? "A circuit on X Layer adds a limit to the fast lane." : "Not used by this vault."} right={view.policy ? <AddressChip address={view.policy.processor} explorer={explorer} label={`circuit ${view.policy.circuit}`} /> : <Badge>off</Badge>} />
        </List>
        <div style={{ marginTop: 12 }}><Disclosure title="What is a circuit rule?">A TapeOut circuit is a tiny logic machine stored on X Layer. If a vault names one, it is asked before every fast send. It can only say no, never yes, so it can only make the vault stricter.</Disclosure></div>
      </Card>
      {role === "visitor" && <Banner tone="neutral">You are viewing this vault without a key.</Banner>}
      <Modal open={share} onClose={() => setShare(false)} title="Invite the guardian" footer={<Button icon="copy" onClick={copy}>Copy the link</Button>}>
        <p>Send this link to the guardian. They should open it inside their phone wallet's browser, where the wallet is already connected, so they can cancel or freeze.</p>
        <code className="lk-linkbox">{link}</code>
        <a className="lk-sub" href={`https://t.me/share/url?url=${encodeURIComponent(link)}`} target="_blank" rel="noreferrer">Share it on Telegram</a>
      </Modal>
    </div>
  );
}
