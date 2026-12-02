import { toHexAddress } from "../lookalike";
// The screen before a vault is open: say what this is, ask who you are, then either connect and set
// up a vault (three steps) or open one you were given. Styles live in create.css.
import { useState } from "react";
import { getAddress, isAddress as viemIsAddress, parseEther, type Address, type PublicClient } from "viem";
import { vaultAbi, vaultBytecode } from "../vault";
import { chains, ensureChain, walletFor, type ChainId } from "../chain";
import { friendly } from "../errors";
import { NATIVE, short, wait } from "../words";
import { AutoHeight, Banner, Button, Card, Disclosure, Field, GroupedAddress, Reveal, Segmented, TextInput, AddressInput, AmountInput, List, Row, Badge, Toggle } from "../ui/components";
import { Icon } from "../ui/icons";
import { ConnectHelp } from "./ConnectHelp";
import { MAINNET } from "../deployments";
import "./create.css";

export const DEMO = { vault: "0xe0C9E3669439AC6A7f17D5C427A14ea1f0966338" as Address, block: 47564093n };

interface Props {
  chainId: ChainId; account: Address | ""; connect: () => void; client: PublicClient;
  onOpen: (a: Address, b: bigint) => void;
}

type Who = "set" | "guard" | "have";

/** Looks for the block a contract was created in, so a pasted address can be opened. Needs a node that keeps old state. */
async function findCreationBlock(client: PublicClient, address: Address): Promise<bigint> {
  let lo = 0n, hi = await client.getBlockNumber();
  const has = async (n: bigint) => ((await client.getCode({ address, blockNumber: n })) ?? "0x") !== "0x";
  if (!(await has(hi))) throw new Error("No contract at that address on this network.");
  while (lo < hi) { const mid = (lo + hi) / 2n; if (await has(mid)) hi = mid; else lo = mid + 1n; }
  return lo;
}

const FORK: { id: Who; title: string; text: string }[] = [
  { id: "set", title: "Set up a vault", text: "You hold the main key and choose the rules." },
  { id: "guard", title: "I was invited as a guardian", text: "You get one key that can cancel and freeze, but cannot send." },
  { id: "have", title: "I already have a vault", text: "Pick it up where you left off." },
];

export function Create({ chainId, account, connect, client, onOpen }: Props) {
  const [who, setWho] = useState<Who>("set");
  const [open, setOpen] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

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

  return (
    <div className="lk-stack">
      <div className="lk-intro">
        <h1>Money that waits before it leaves.</h1>
        <p>Latchkey is a vault with two keys. You keep the money. Anything unusual waits, and the second key can stop it.</p>
        {!account && <p className="lk-cr-wallet"><Icon name="wallet" size={18} /><span><b>You need a wallet.</b> A wallet is an app, on your phone or in your browser, like MetaMask. It tells the vault which key you are. It never hands over your keys.</span></p>}
      </div>

      <fieldset className="lk-cr-fork">
        <legend>Who are you?</legend>
        {FORK.map((f) => (
          <label key={f.id} className={who === f.id ? "on" : ""}>
            <input type="radio" name="who" value={f.id} checked={who === f.id} onChange={() => { setWho(f.id); setProblem(null); }} />
            <b>{f.title}</b><span>{f.text}</span>
          </label>
        ))}
      </fieldset>

      {/* switching the answer swaps what is below with a short fade, not a cut */}
      <div className="lk-stack lk-swap-soft" key={who + (account ? "+" : "-")}>
      {who === "set" && (account
        ? <Wizard chainId={chainId} account={account} client={client} connect={connect} onOpen={onOpen} />
        : <>
            <ConnectHelp connect={connect} />
            <SamplePeek />
          </>)}

      {who !== "set" && (
        <Card title={who === "guard" ? "Open the vault you guard" : "Open your vault"}>
          <div className="lk-form">
            {who === "guard"
              ? <p className="lk-cr-expect"><b>What to expect.</b> You get one key. It can cancel a send that is waiting and freeze the vault. It cannot send money out. Paste the link or the vault address the owner sent you, then connect the wallet you gave them.</p>
              : <p className="lk-cr-expect">Paste the link you saved, or the vault address. Then connect the wallet you used to make it.</p>}
            <Field label="Paste a vault link or address" hint={who === "guard" ? "A guardian opens the link they were sent." : undefined}
              children={(id) => <TextInput id={id} mono value={open} onChange={(e) => setOpen(toHexAddress(e.target.value))} placeholder="https://… or 0x…" />} />
            <div className="lk-actions">
              <Button size="lg" icon="arrow" loading={busy} disabled={!open.trim()} onClick={openExisting}>Open it</Button>
            </div>
            <Reveal show={!!problem}><Banner tone="danger" title="Something went wrong">{problem}</Banner></Reveal>
          </div>
        </Card>
      )}
      {who === "guard" && !account && <ConnectHelp connect={connect} title="Connect your guardian wallet" />}
      </div>

      {(chainId === 1952 || (chainId === 196 && MAINNET?.vault)) && (
        <div className="lk-actions">
          {chainId === 1952 && !MAINNET?.vault && <Button variant="ghost" icon="eye" onClick={() => onOpen(DEMO.vault, DEMO.block)}>Look at the demo vault</Button>}
          {MAINNET?.vault && (chainId === 196
            ? <Button variant="ghost" icon="eye" onClick={() => onOpen(MAINNET!.vault!, BigInt(MAINNET!.fromBlock ?? 0))}>Look at the live vault</Button>
            : <a className="lk-btn lk-btn-ghost lk-btn-md" href={`?v=${MAINNET.vault}&b=${MAINNET.fromBlock ?? 0}&n=196`}><Icon name="eye" size={18} /><span>Look at the live vault (mainnet)</span></a>)}
        </div>
      )}
      <p className="lk-sub lk-cr-foot"><Icon name="info" size={14} /> Unaudited code. Read how it works on the <a href="../">home page</a>.</p>
    </div>
  );
}

// ------------------------------------------------------------------ sample peek
/** A greyed picture of the Overview, so a visitor sees what they get. Static and not clickable. */
function SamplePeek() {
  return (
    <section className="lk-cr-peek" aria-label="A sample vault, not a real one">
      <p className="lk-cr-peek-tag"><Badge tone="wait">Sample</Badge> Not a real vault. This is what yours looks like once it is set up.</p>
      <div className="lk-cr-peek-in" aria-hidden="true">
        <div className="lk-cr-pk-head"><b>Overview</b><span className="lk-cr-pk-pill">Guarded</span></div>
        <div className="lk-cr-pk-stats">
          <div><small>In the vault</small><b>12.40 OKB</b></div>
          <div><small>Fast lane left today</small><b>0.60 of 1 OKB</b></div>
        </div>
        <div className="lk-cr-pk-wait">
          <div><b>Send 3 OKB to 0x71C7…976F</b><small>Not a saved address, so it waits. Goes out in 23:10:21.</small></div>
          <span className="lk-cr-pk-bar"><i /></span>
          <span className="lk-cr-pk-btn">Cancel it</span>
        </div>
        <div className="lk-cr-pk-row"><span>Guardian</span><code>0x7099…79C8</code></div>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ the wizard
const WAITS = [{ value: 2, label: "2 min", hint: "demo" }, { value: 60, label: "1 hour" }, { value: 1440, label: "24 hours", hint: "usual" }, { value: 4320, label: "3 days" }];
const STEPS = [{ name: "Guardian", hint: "A second wallet" }, { name: "Rules", hint: "Two choices" }, { name: "Review", hint: "You sign" }];

function Wizard({ chainId, account, client, connect, onOpen }: Pick<Props, "chainId" | "client" | "connect" | "onOpen"> & { account: Address }) {
  const [step, setStep] = useState(0);
  const [guardian, setGuardian] = useState("");
  const [checked, setChecked] = useState(false); // "this is the address in my wallet"
  const [minutes, setMinutes] = useState(1440);
  const [cap, setCap] = useState("1");
  const [first, setFirst] = useState("");
  const [proc, setProc] = useState("");
  const [circuit, setCircuit] = useState("1");
  const [agent, setAgent] = useState(false); // the owner key will be an AI agent's
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const gValid = viemIsAddress(guardian);
  const gOk = gValid && getAddress(guardian) !== account;
  const recips = first.split(/[\s,]+/).filter(Boolean).map(toHexAddress);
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
        args: [account, getAddress(guardian), BigInt(minutes * 60), BigInt(7 * 24 * 3600), [NATIVE], [parseEther(cap)], recips.map(getAddress), proc ? getAddress(proc) : NATIVE, BigInt(proc ? circuit : 0), agent],
      });
      const r = await client.waitForTransactionReceipt({ hash });
      onOpen(r.contractAddress as Address, r.blockNumber);
    } catch (e: any) { setProblem("Could not create the vault. " + friendly(e)); } finally { setBusy(false); }
  }

  const doPaste = async () => { try { changeGuardian((await navigator.clipboard.readText()).trim()); } catch { /* clipboard blocked */ } };
  const changeGuardian = (v: string) => { setGuardian(toHexAddress(v)); setChecked(false); };
  const waitWords = wait(minutes * 60);

  return (
    <>
      <p className="lk-cr-ready"><Badge tone="guard" icon="phone">Have ready</Badge><span>Your phone wallet, so you can copy its address.</span></p>
      <Card pad={false}>
        <div className="lk-card-body lk-stack">
          <ol className="lk-steps lk-cr-steps" aria-label="Progress">
            {STEPS.map((s, i) => (
              <li key={s.name} className={i < step ? "done" : i === step ? "now" : ""} aria-current={i === step ? "step" : undefined}>
                <span className="lk-step-dot">{i < step ? <Icon name="check" size={14} /> : i + 1}</span>
                <span className="lk-step-l">{s.name}</span>
                <small className="lk-cr-hint">{s.hint}</small>
              </li>
            ))}
          </ol>

          {/* the card slides to the height of the next step while the step fades in, so nothing below jumps */}
          <AutoHeight>
          <div key={step} className="lk-swap-soft">
          {step === 0 && (
            <div className="lk-form">
              <h2 className="lk-h2">Pick your guardian</h2>
              <div className="lk-cr-keys">
                <section className="lk-cr-key" aria-label="Owner key">
                  <Badge tone="safe">Key 1</Badge>
                  <h3>Owner</h3>
                  <p className="lk-cr-where">This wallet, {short(account)}</p>
                  <ul>
                    <li className="y"><Icon name="check" size={16} /><span>Puts money in and sends it</span></li>
                    <li className="y"><Icon name="check" size={16} /><span>Saves addresses (they wait first)</span></li>
                    <li className="n"><Icon name="x" size={16} /><span>Cannot skip the wait on an unusual send</span></li>
                  </ul>
                </section>
                <section className="lk-cr-key lk-cr-key-g" aria-label="Guardian key">
                  <Badge tone="guard">Key 2</Badge>
                  <h3>Guardian</h3>
                  <p className="lk-cr-where">Your phone wallet, or someone you trust</p>
                  <ul>
                    <li className="y"><Icon name="check" size={16} /><span>Cancels anything that is waiting</span></li>
                    <li className="y"><Icon name="check" size={16} /><span>Freezes the whole vault</span></li>
                    <li className="n"><Icon name="x" size={16} /><span>Cannot send money</span></li>
                  </ul>
                </section>
              </div>
              <Field label="Guardian wallet address" hint="Open the wallet on the other device, copy its address, paste it here. It must not be this wallet."
                error={guardian && !gValid ? "That is not a full address." : guardian && !gOk ? "The guardian must be a different wallet from yours." : undefined}
                children={(id) => <TextInput id={id} mono invalid={!!guardian && !gOk} value={guardian} placeholder="0x…" onChange={(e) => changeGuardian(e.target.value.trim())}
                  suffix={!guardian ? <button type="button" className="lk-link" onClick={doPaste}>Paste</button> : undefined} />} />
              {gOk && (
                <div className="lk-cr-check lk-swap">
                  <span className="lk-cr-lab">Open your guardian wallet and check that the first and last characters match.</span>
                  <GroupedAddress address={getAddress(guardian)} />
                  <label className="lk-cr-ck"><input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} /><span>Yes, this is the address in my wallet</span></label>
                </div>
              )}
              <div className="lk-actions"><Button size="lg" icon="arrow" disabled={!gOk || !checked} onClick={() => setStep(1)}>Next: rules</Button></div>
            </div>
          )}

          {step === 1 && (
            <div className="lk-form">
              <h2 className="lk-h2">Set the rules</h2>
              <div className="lk-cr-sentence">
                <p>Unusual sends wait</p>
                <Segmented label="How long unusual sends wait" value={minutes} onChange={setMinutes} options={WAITS} />
                <p>Up to <input className="lk-cr-cap" inputMode="decimal" aria-label="Daily limit for the fast lane, in OKB" value={cap} spellCheck={false} autoComplete="off"
                  aria-invalid={!capOk || undefined} onChange={(e) => setCap(e.target.value.replace(/,/g, "."))} /> OKB a day can go to saved addresses without waiting.</p>
                {!capOk && <p className="lk-field-msg lk-field-err" role="alert"><Icon name="warn" size={14} />Enter a number above zero.</p>}
              </div>
              <div className="lk-cr-thief">
                <Icon name="shield" size={20} />
                <p><b>What a thief with only your owner key faces.</b> A new address or a big send waits <b>{waitWords}</b> first. You or your guardian can cancel it in that time.
                  {capOk ? <> Sends to saved addresses are held to <b>{cap} OKB</b> a day.</> : null}
                  {recips.length === 0 ? " Nothing is saved yet, so everything waits." : ""}</p>
                <p className="lk-sub">The day resets at midnight UTC, so around that moment up to two days of the limit can go out close together.</p>
              </div>
              <Field label="Saved addresses to start with (optional)" hint="Addresses you pay often, separated by spaces. These work right away. Later ones wait."
                error={!recipsOk ? "One of these is not a full address." : undefined}
                children={(id) => <TextInput id={id} mono value={first} onChange={(e) => setFirst(e.target.value)} placeholder="0x… 0x…" />} />
              <div className="lk-actions"><Button variant="ghost" onClick={() => setStep(0)}>Back</Button><Button size="lg" icon="arrow" disabled={!capOk || !recipsOk} onClick={() => setStep(2)}>Next: review</Button></div>
            </div>
          )}

          {step === 2 && (
            <div className="lk-form">
              <h2 className="lk-h2">Check it, then create</h2>
              <div className="lk-cr-receipt">
                <p className="lk-cr-rcpt-h"><span>Your vault</span><span>{chainId === 196 ? "X Layer" : "Test network"}</span></p>
                <List>
                  <Row icon="key" tone="safe" title="Owner" meta={<code>{short(account)}</code>} />
                  <Row icon="phone" tone="guard" title="Guardian" meta={<><span className="lk-cr-line">Can cancel and freeze. Cannot send.</span><GroupedAddress address={getAddress(guardian)} /></>} />
                  <Row icon="clock" tone="wait" title={`Unusual sends wait ${waitWords}`} meta="Either key can cancel in that time." />
                  <Row icon="shield" tone="safe" title={`Fast lane: up to ${cap} OKB a day`} meta={recips.length ? `To ${recips.length} saved ${recips.length === 1 ? "address" : "addresses"}.` : "No saved addresses yet, so everything waits."} />
                  <Row icon="key" tone="neutral" title="Approvals are capped and expire" meta="Unlimited approvals are refused." />
                  {agent && <Row icon="phone" tone="guard" title="The owner key is an AI agent" meta="Its approvals always wait, and you watch it from the guardian key. Turning this off waits too." />}
                </List>
                <p className="lk-cr-rcpt-f">Your wallet asks you to sign, then you get a link to send your guardian.</p>
              </div>
              <Toggle checked={agent} onChange={setAgent} label="The owner key belongs to an AI agent (you keep the guardian key)" />
              <Disclosure title="Optional extra rule (TapeOut circuit)">
                <p className="lk-sub">A circuit adds one more check on the fast lane: a big first payment to a new address waits even if the address is saved. It can only ever make the vault stricter, never looser. It works on X Layer mainnet only, not on the test network. Leave these empty to skip.</p>
                <Field label="TapeOut processor address" children={(id) => <AddressInput id={id} value={proc} onChange={setProc} paste={false} />} />
                <Field label="Circuit id" children={(id) => <TextInput id={id} value={circuit} onChange={(e) => setCircuit(e.target.value)} />} />
              </Disclosure>
              {chainId !== 196 && <Banner tone="neutral" title="Test network">This creates a practice vault with free test coins. Nothing here has real value.</Banner>}
              {chainId === 196 && <Banner tone="danger" title="Real money. Unaudited code.">Use small amounts only.</Banner>}
              <div className="lk-actions"><Button variant="ghost" onClick={() => setStep(1)}>Back</Button>
                <Button size="lg" icon="lock" loading={busy} onClick={create}>Create the vault</Button></div>
            </div>
          )}
          </div>
          </AutoHeight>
        </div>
      </Card>
      <Reveal show={!!problem}><Banner tone="danger" title="Something went wrong">{problem}</Banner></Reveal>
    </>
  );
}
