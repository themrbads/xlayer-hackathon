import { useState } from "react";
import { Badge, Banner, Button, Card, EmptyState, Field, List, Row, AddressInput, AddressChip } from "../ui/components";
import { useV } from "../ctx";
import { wait, when } from "../words";
import { AddressVerdict, isAddress } from "./shared";

export function People() {
  const { view, role, known, run, write, busy, now, explorer } = useV();
  const [a, setA] = useState("");
  const keys = role === "owner" || role === "guardian";
  return (
    <div className="lk-stack">
      <Banner tone="guard" icon="shield" title="Saved addresses are the fast lane">Money can go to these right away, up to the daily limit. A new one only starts working after {wait(view.delay)}, which gives the guardian time to say no.</Banner>
      <Card title="Saved addresses">
        {view.recipients.length === 0 ? <EmptyState icon="user" title="No saved addresses yet">Until you save one, every send waits.</EmptyState> : (
          <List>{view.recipients.map((r) => {
            const wait_ = r.activeAt > now;
            return (
              <Row key={r.address} icon="user" tone={wait_ ? "wait" : "safe"} title={<AddressChip address={r.address} explorer={explorer} />}
                meta={wait_ ? <Badge tone="wait" icon="clock">active {when(r.activeAt)}</Badge> : <Badge tone="safe" icon="check">active</Badge>}
                right={keys && <Button size="sm" variant="ghost" icon="trash" disabled={busy} onClick={() => run("Remove", write("removeRecipient", [r.address]))}>Remove</Button>} />
            );
          })}</List>
        )}
      </Card>
      {role === "owner" && (
        <Card title="Save a new address">
          <div className="lk-form">
            <Field label="Address" hint={`It can be used after ${wait(view.delay)}.`} children={(id) => <AddressInput id={id} value={a} onChange={setA} />} />
            <AddressVerdict target={a} known={known} view={view} now={now} />
            <div className="lk-actions"><Button disabled={busy || !isAddress(a)} loading={busy} icon="plus" onClick={async () => { if (await run("Save address", write("addRecipient", [a]))) setA(""); }}>Save address</Button></div>
          </div>
        </Card>
      )}
    </div>
  );
}
