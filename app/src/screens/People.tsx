import { useState } from "react";
import { Badge, Banner, Button, Card, EmptyState, Field, List, Live, Row, AddressInput, AddressChip, Modal, TextInput } from "../ui/components";
import { useV } from "../ctx";
import { short, wait } from "../words";
import { AddressVerdict, countdown, isAddress } from "./shared";
import { XRay } from "./XRay";
import "./send.css";

const NAME_HINT = "Kept in this browser only. The vault stores just the address, so another device will not see the name.";

export function People() {
  const { view, role, known, run, write, busy, now, explorer, names } = useV();
  const [a, setA] = useState("");
  const [name, setName] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const keys = role === "owner" || role === "guardian";
  const getting = view.recipients.some((r) => r.activeAt > now);
  const label = (addr: string) => names.get(addr) ?? short(addr);

  const save = async () => {
    const ok = await run("Save address", write("addRecipient", [a]), { done: `Saved. It starts working in ${wait(view.delay)}.` });
    if (ok) { if (name.trim()) names.set(a, name); setA(""); setName(""); }
  };
  const remove = async () => {
    if (!removing) return;
    const ok = await run("Remove", write("removeRecipient", [removing]), { done: "Removed. Sends there wait again." });
    if (ok) setRemoving(null);
  };

  return (
    <div className="lk-stack">
      <Banner tone="guard" icon="shield" title="Saved addresses are the fast lane">Money can go to these right away, up to the daily limit. A new one only starts working after {wait(view.delay)}, which gives the guardian time to say no.</Banner>
      <Card title="Saved addresses" aside={<span className="lk-sub">Names stay in this browser</span>}>
        {view.recipients.length === 0 ? <EmptyState icon="user" title="No saved addresses yet">Until you save one, every send waits.</EmptyState> : (
          <List>{view.recipients.map((r) => {
            const pending = r.activeAt > now;
            const nm = names.get(r.address);
            return (
              <Row key={r.address} icon="user" tone={pending ? "wait" : "safe"}
                title={<span className="lk-pp-t">{nm && <b className="lk-pp-name">{nm}</b>}<AddressChip address={r.address} explorer={explorer} /></span>}
                meta={pending
                  ? <span className="lk-pp-m"><Badge tone="wait" icon="clock">Getting ready</Badge> <b>ready in <Live>{(n) => countdown(r.activeAt - n)}</Live></b>. Until then, sends to it wait too.</span>
                  : <span className="lk-pp-m"><Badge tone="safe" icon="check">Active</Badge> Sends up to the daily limit go right away.</span>}
                right={<>
                  {role === "owner" && <Button size="sm" variant="ghost" className="lk-tap" onClick={() => { setNaming(r.address); setDraft(nm ?? ""); }}>{nm ? "Rename" : "Add a name"}</Button>}
                  {keys && <Button size="sm" variant="ghost" className="lk-tap" icon="trash" disabled={busy} onClick={() => setRemoving(r.address)}>Remove</Button>}
                </>} />
            );
          })}</List>
        )}
        {getting && <p className="lk-sub lk-pp-why">Why new addresses wait: if someone got hold of a key, they could add their own address and use it at once. The wait gives the other key time to notice and remove it.</p>}
      </Card>
      {role === "owner" && (
        <Card title="Save a new address">
          <div className="lk-form">
            <Field label="Name (optional)" hint={NAME_HINT} children={(id) => <TextInput id={id} value={name} maxLength={40} placeholder="Rent" autoComplete="off" onChange={(e) => setName(e.target.value)} />} />
            <Field label="Address" hint={`It can be used after ${wait(view.delay)}.`} children={(id) => <AddressInput id={id} value={a} onChange={setA} />} />
            <AddressVerdict target={a} known={known} view={view} now={now} use="save" />
            {isAddress(a) && <XRay address={a} />}
            <div className="lk-actions"><Button disabled={busy || !isAddress(a)} loading={busy} icon="plus" onClick={save}>Save address</Button></div>
          </div>
        </Card>
      )}

      <Modal open={!!removing} onClose={() => setRemoving(null)} title={`Remove ${removing ? label(removing) : ""}?`}
        footer={<><Button variant="ghost" onClick={() => setRemoving(null)}>Keep it</Button><Button variant="danger" icon="trash" loading={busy} onClick={remove}>Remove</Button></>}>
        <p>Sends to this address will wait {wait(view.delay)} again, and be checked like any new address.</p>
        <p className="lk-sub">Either key can remove an address, and it takes effect straight away. Saving it again would take {wait(view.delay)} to start working.</p>
      </Modal>

      <Modal open={!!naming} onClose={() => setNaming(null)} title="Name this address"
        footer={<><Button variant="ghost" onClick={() => setNaming(null)}>Cancel</Button><Button onClick={() => { if (naming) names.set(naming, draft); setNaming(null); }}>Save name</Button></>}>
        <Field label="Name" hint={NAME_HINT} children={(id) => <TextInput id={id} value={draft} maxLength={40} placeholder="Rent" autoComplete="off" onChange={(e) => setDraft(e.target.value)} />} />
      </Modal>
    </div>
  );
}
