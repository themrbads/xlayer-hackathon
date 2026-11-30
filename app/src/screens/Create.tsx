import { useState } from "react";
import { getAddress, isAddress as viemIsAddress, parseEther, type Address, type PublicClient } from "viem";
import { vaultAbi, vaultBytecode } from "../vault";
import { chains, ensureChain, walletFor, type ChainId } from "../chain";
import { friendly } from "../errors";
import { NATIVE, wait } from "../words";
import { Banner, Button, Card, Disclosure, Field, Segmented, Stepper, TextInput, AddressInput, AmountInput, List, Row } from "../ui/components";
import { Icon } from "../ui/icons";

export const DEMO = { vault: "0xe0C9E3669439AC6A7f17D5C427A14ea1f0966338" as Address, block: 47564093n };

interface Props {
  chainId: ChainId; account: Address | ""; connect: () => void; client: PublicClient;
  onOpen: (a: Address, b: bigint) => void;
}

/** Looks for the block a contract was created in, so a pasted address can be opened. Needs a node that keeps old state. */
async function findCreationBlock(client: PublicClient, address: Address): Promise<bigint> {
  let lo = 0n, hi = await client.getBlockNumber();
  const has = async (n: bigint) => ((await client.getCode({ address, blockNumber: n })) ?? "0x") !== "0x";
  if (!(await has(hi))) throw new Error("No contract at that address on this network.");
  while (lo < hi) { const mid = (lo + hi) / 2n; if (await has(mid)) hi = mid; else lo = mid + 1n; }
  return lo;
}

export function Create({ chainId, account, connect, client, onOpen }: Props) {
  const [step, setStep] = useState(0);
  const [guardian, setGuardian] = useState("");
  const [minutes, setMinutes] = useState(1440);
  const [cap, setCap] = useState("1");
  const [first, setFirst] = useState("");
  const [proc, setProc] = useState("");
  const [circuit, setCircuit] = useState("1");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  const gOk = viemIsAddress(guardian) && (!account || getAddress(guardian) !== account);
  const recips = first.split(/[\s,]+/).filter(Boolean);
  const recipsOk = recips.every((r) => viemIsAddress(r));
  const capOk = Number(cap) > 0;

  async function create() {
    try {
      setBusy(true); setProblem(null);
      if (!account) { connect(); return; }
      if (proc && !viemIsAddress(proc)) throw new Error("The circuit processor must be a full address, or empty.");
      await ensureChain(chainId);
      const hash = await walletFor(chainId).deployContract({
        abi: vaultAbi, bytecode: vaultBytecode, account, chain: chains[chainId],
        args: [account, getAddress(guardian), BigInt(minutes * 60), BigInt(7 * 24 * 3600), [NATIVE], [parseEther(cap)], recips.map(getAddress), proc ? getAddress(proc) : NATIVE, BigInt(proc ? circuit : 0)],
      });
      const r = await client.waitForTransactionReceipt({ hash });
      onOpen(r.contractAddress as Address, r.blockNumber);
    } catch (e: any) { setProblem("Could not create the vault. " + friendly(e)); } finally { setBusy(false); }
  }

  async function openExisting() {
    setProblem(null);
    const t = open.trim();
    try {
      if (viemIsAddress(t)) { setBusy(true); onOpen(getAddress(t), await findCreationBlock(client, getAddress(t))); return; }
      const u = new URL(t); const v = u.searchParams.get("v");
      if (v && viemIsAddress(v)) { onOpen(getAddress(v), BigInt(u.searchParams.get("b") || 0)); return; }
      throw new Error("That does not look like a vault link or address.");
    } catch (e: any) { setProblem(e.message?.includes("No contract") || e.message?.includes("look like") ? e.message : "Could not open that. Paste the whole link you were sent."); } finally { setBusy(false); }
  }

  const steps = ["Guardian", "Rules", "Review"];
  return (
    <div className="lk-stack">
      <div className="lk-intro">
        <h1>Make a vault that makes thieves wait</h1>
        <p>You keep the money. A second key, held by you on your phone or by someone you trust, can stop anything unusual. It takes about two minutes.</p>
      </div>
      <Card pad={false}>
        <div className="lk-card-body lk-stack">
          <Stepper steps={steps} current={step} />
          {step === 0 && (
            <div className="lk-form">
              <h2 className="lk-h2">Pick your guardian</h2>
              <p className="lk-sub">The guardian is a second wallet. It can cancel and freeze, but it cannot send. Ideally it lives on your phone, not on the computer you use for the owner wallet.</p>
              <Field label="Guardian wallet address" hint="Open the wallet on the other device, copy its address, paste it here."
                error={guardian && !viemIsAddress(guardian) ? "That is not a full address." : guardian && !gOk ? "The guardian must be a different wallet from yours." : undefined}
                children={(id) => <AddressInput id={id} value={guardian} onChange={setGuardian} invalid={!!guardian && !gOk} />} />
              <div className="lk-actions"><Button size="lg" icon="arrow" disabled={!gOk} onClick={() => setStep(1)}>Next: rules</Button></div>
            </div>
          )}
          {step === 1 && (
            <div className="lk-form">
              <h2 className="lk-h2">Set the rules</h2>
              <Field label="How long should unusual sends wait?" hint="This is the time your guardian has to notice and cancel." children={() =>
                <Segmented label="Wait" value={minutes} onChange={setMinutes} options={[{ value: 2, label: "2 min", hint: "demo" }, { value: 60, label: "1 hour" }, { value: 1440, label: "24 hours", hint: "usual" }, { value: 4320, label: "3 days" }]} />} />
              <Field label="Daily limit for the fast lane" hint="Most that can go to a saved address in a day without waiting." error={!capOk ? "Enter a number above zero." : undefined}
                children={(id) => <AmountInput id={id} value={cap} onChange={setCap} symbol="OKB" />} />
              <Field label="Saved addresses to start with (optional)" hint="Addresses you pay often, separated by spaces. These work right away. Later ones wait." error={!recipsOk ? "One of these is not a full address." : undefined}
                children={(id) => <TextInput id={id} mono value={first} onChange={(e) => setFirst(e.target.value)} placeholder="0x… 0x…" />} />
              <div className="lk-actions"><Button variant="ghost" onClick={() => setStep(0)}>Back</Button><Button size="lg" icon="arrow" disabled={!capOk || !recipsOk} onClick={() => setStep(2)}>Next: review</Button></div>
            </div>
          )}
          {step === 2 && (
            <div className="lk-form">
              <h2 className="lk-h2">Check it, then create</h2>
              <List>
                <Row icon="phone" tone="guard" title="Guardian" meta={<code>{guardian}</code>} />
                <Row icon="clock" tone="wait" title={`Unusual sends wait ${wait(minutes * 60)}`} meta="Either key can cancel in that time." />
                <Row icon="shield" tone="safe" title={`Fast lane: up to ${cap} OKB a day`} meta={recips.length ? `To ${recips.length} saved ${recips.length === 1 ? "address" : "addresses"}.` : "No saved addresses yet, so everything waits."} />
                <Row icon="key" tone="neutral" title="Approvals are capped and expire" meta="Unlimited approvals are refused." />
              </List>
              <Disclosure title="Optional: a TapeOut circuit as an extra rule">
                <p>A circuit on X Layer mainnet can add a limit to the fast lane: a big first payment to a new address waits even if the address is saved. It can only make the vault stricter. Leave empty to skip. Circuits are not on the test network.</p>
                <Field label="TapeOut processor address" children={(id) => <AddressInput id={id} value={proc} onChange={setProc} paste={false} />} />
                <Field label="Circuit id" children={(id) => <TextInput id={id} value={circuit} onChange={(e) => setCircuit(e.target.value)} />} />
              </Disclosure>
              {chainId !== 196 && <Banner tone="neutral" title="Test network">This creates a practice vault with free test coins. Nothing here has real value.</Banner>}
              {chainId === 196 && <Banner tone="danger" title="Real money. Unaudited code.">Use small amounts only.</Banner>}
              <div className="lk-actions"><Button variant="ghost" onClick={() => setStep(1)}>Back</Button>
                <Button size="lg" icon={account ? "lock" : "user"} loading={busy} onClick={account ? create : connect}>{account ? "Create the vault" : "Connect wallet to create"}</Button></div>
            </div>
          )}
        </div>
      </Card>
      {problem && <Banner tone="danger" title="Something went wrong">{problem}</Banner>}

      <Card title="Already have a vault?">
        <div className="lk-form">
          <Field label="Paste a vault link or address" hint="A guardian opens the link they were sent." children={(id) => <TextInput id={id} mono value={open} onChange={(e) => setOpen(e.target.value)} placeholder="https://… or 0x…" />} />
          <div className="lk-actions">
            <Button variant="secondary" disabled={!open.trim() || busy} onClick={openExisting}>Open it</Button>
            {chainId === 1952 && <Button variant="ghost" icon="eye" onClick={() => onOpen(DEMO.vault, DEMO.block)}>Look at the demo vault</Button>}
          </div>
        </div>
      </Card>
      <p className="lk-sub" style={{ textAlign: "center" }}><Icon name="info" size={14} /> Unaudited code. Read how it works on the <a href="../">home page</a>.</p>
    </div>
  );
}
