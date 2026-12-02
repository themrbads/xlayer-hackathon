// "Verify this decision": the vault's policy circuit, re-run in this browser from the netlist stored on
// chain, next to the chain's own answer. Shows the eight facts, the verdict, a gate diagram and the rules.
// With `send` it reads the facts of that send from the vault; without, the facts are switches to try.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Address, Hex } from "viem";
import { AutoHeight, Badge, Banner, Button, Reveal, Skeleton } from "../ui/components";
import { Icon } from "../ui/icons";
import { useV } from "../ctx";
import { vaultAbi } from "../vault";
import { chainEval, compareAnswers, depths, evaluate, FACTS, firedRules, INPUTS, knownPreset, readCircuit, type ChainAnswer, type Circuit, type Gate } from "../circuit";
import { tapeoutTx } from "../deployments";
import "./verify.css";

export interface SendFacts { token: string; to: string; amount: bigint; isApproval?: boolean }

type Load = { circuit: Circuit; vaultHash?: Hex } | { error: string } | null;

export function Verify({ send, finalFast, why }: { send?: SendFacts; finalFast?: boolean; why?: ReactNode }) {
  const { view, client, vault, explorer, chainId } = useV();
  const policy = view.policy;
  const [load, setLoad] = useState<Load>(null);
  const [bits, setBits] = useState<number | null>(send ? null : 0);
  const [factsError, setFactsError] = useState<string | null>(null);
  // tagged with the byte it answers, so an answer to an earlier byte is never shown as the answer to this one
  const [chainAns, setChainAns] = useState<ChainAnswer>(null);

  // the circuit itself, and the fingerprint the vault saved when the policy was chosen
  useEffect(() => {
    if (!policy) return;
    let live = true;
    setLoad(null);
    Promise.all([
      readCircuit(client, policy.processor as Address, BigInt(policy.circuit)),
      client.readContract({ address: vault, abi: vaultAbi, functionName: "policyNetlistHash" } as any).then((h) => h as Hex, () => undefined),
    ]).then(([circuit, vaultHash]) => live && setLoad({ circuit, vaultHash }))
      .catch((e: any) => live && setLoad({ error: e.shortMessage || e.message }));
    return () => { live = false; };
  }, [client, vault, policy?.processor, policy?.circuit]);

  // the facts of this send, read live from the vault. When the vault changes the facts are read again, but the
  // ones on screen stay until the new ones arrive (only a different send starts from empty)
  const sendKey = send ? `${send.token}:${send.to}:${send.amount}:${!!send.isApproval}` : "";
  const factsFor = useRef(sendKey);
  useEffect(() => {
    if (!send) return;
    let live = true;
    if (factsFor.current !== sendKey) { factsFor.current = sendKey; setBits(null); }
    setFactsError(null);
    client.readContract({ address: vault, abi: vaultAbi, functionName: "policyInputs", args: [send.token, send.to, send.amount, !!send.isApproval] } as any)
      .then((b) => live && setBits(Number(b)))
      .catch(() => live && setFactsError("This vault could not list the facts of this send. Older vaults (version 1) do not have that."));
    return () => { live = false; };
  }, [client, vault, sendKey, view]);

  // the chain's own answer for the same byte
  useEffect(() => {
    if (!policy || bits === null) return;
    let live = true;
    const input = bits;
    chainEval(client, policy.processor as Address, BigInt(policy.circuit), input)
      .then((out) => live && setChainAns({ input, out }), () => live && setChainAns({ input, out: "error" }));
    return () => { live = false; };
  }, [client, policy?.processor, policy?.circuit, bits]);

  if (!policy) return <NoPolicy />;

  const circuit = load && "circuit" in load ? load.circuit : null;
  const run = circuit && bits !== null ? evaluate(circuit.gates, circuit.nIn, circuit.nOut, bits) : null;
  const browser = run ? run.outputs[0] : null;
  const preset = circuit ? knownPreset(circuit.netlist) : undefined;
  const fired = preset && bits !== null ? firedRules(preset, bits) : [];
  const sameCircuit = circuit && load && "circuit" in load && load.vaultHash ? load.vaultHash.toLowerCase() === circuit.hash.toLowerCase() : undefined;
  const { chain, match } = compareAnswers(browser, chainAns, bits);
  const tx = tapeoutTx(chainId, policy.processor, policy.circuit);
  const linkable = !explorer.startsWith("http://127.");
  const toggle = (i: number) => !send && setBits((b) => (b ?? 0) ^ (1 << i));

  return (
    <AutoHeight>
    <div className="lk-vf">
      <p className="lk-vf-lead">
        {send
          ? "Before a send uses the fast lane, the vault packs eight facts about it into one byte and asks a TapeOut circuit on X Layer. Your browser has just fetched that circuit and worked out the answer itself."
          : "Try it: switch facts on and off. Your browser works out the circuit's answer from the circuit stored on chain, and asks the chain for its answer too."}
      </p>

      <section aria-label="The facts">
        <h4 className="lk-vf-h">{send ? "The facts about this send" : "Facts to try"}</h4>
        {factsError && <Banner tone="neutral">{factsError}</Banner>}
        {bits === null && !factsError ? <Skeleton h={120} /> : bits !== null && (
          <ul className="lk-vf-facts">
            {INPUTS.map((f, i) => {
              const on = ((bits >> i) & 1) === 1;
              const body = <><span className="lk-vf-dot" aria-hidden />
                <span className="lk-vf-ft"><b>{FACTS[f].short}</b><span>{on ? FACTS[f].on : FACTS[f].off}</span></span>
                <span className="lk-vf-yn">{on ? "yes" : "no"}</span></>;
              return (
                <li key={f} className={on ? "on" : ""}>
                  {send ? <div className="lk-vf-fact">{body}</div>
                    : <button type="button" className="lk-vf-fact" aria-pressed={on} onClick={() => toggle(i)}>{body}</button>}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {load && "error" in load && <Banner tone="danger" title="Could not read the circuit">{load.error}</Banner>}
      {!load && <Skeleton h={90} />}

      {circuit && bits !== null && (
        <>
          <section className="lk-vf-verdicts" aria-label="The answer">
            {/* each answer fades in where the last one was; "Asking the chain" only shows if the chain takes a while,
                and the boxes keep their height, so flipping a fact never makes the area blink or jump */}
            <div className="lk-vf-v" data-testid="verify-browser" data-verdict={browser ?? ""}>
              <span className="lk-vf-who"><Icon name="eye" size={14} /> Worked out in your browser</span>
              <span className="lk-vf-slot"><Answer key={String(browser)} v={browser} /></span>
            </div>
            <div className="lk-vf-v" data-testid="verify-chain" data-verdict={typeof chain === "number" ? chain : ""}>
              <span className="lk-vf-who"><Icon name="link" size={14} /> The chain's answer</span>
              <span className="lk-vf-slot">
                {chain === "asking" ? <span className="lk-vf-asking lk-later" data-testid="verify-asking"><span className="lk-spin" aria-hidden /> Asking the chain…</span>
                  : chain === "error" ? <span className="lk-sub lk-swap">The processor did not answer.</span> : <Answer key={chain} v={chain} />}
              </span>
            </div>
            <div className="lk-vf-match" data-testid="verify-match" data-match={match === null ? "" : String(match)}>
              {match === null ? <span className={"lk-sub " + (chain === "error" ? "lk-swap" : "lk-later")}>{chain === "error" ? "Cannot compare" : "Comparing…"}</span>
                : <span className="lk-swap" key={String(match)}>{match ? <Badge tone="safe" icon="check">They match</Badge> : <Badge tone="danger" icon="warn">They do not match</Badge>}</span>}
            </div>
          </section>

          <Reveal show={fired.length > 0}>
            <p className="lk-vf-why"><b>Why it waits:</b> {fired.map((r) => r.why).join("; ")}.</p>
          </Reveal>
          {send && finalFast !== undefined && (
            <p className="lk-vf-final">
              {finalFast
                ? <><b>The send goes right away.</b> The vault's own checks passed too: a saved address, room in today's limit, no look-alike.</>
                : browser === 1
                  ? <><b>The circuit allows it, but the send still waits.</b> The circuit can only add limits; the vault's own rules come first. {why}</>
                  : <><b>So the send waits.</b> Either key can cancel it while it waits.</>}
            </p>
          )}

          <GateDiagram gates={circuit.gates} nIn={circuit.nIn} signals={run!.signals} />

          {preset ? (
            <section aria-label="The rules of this circuit">
              <h4 className="lk-vf-h">{preset.name}: the fast lane closes if any line is true</h4>
              <ul className="lk-vf-rules">
                {preset.blocks.map((r) => {
                  const hit = fired.includes(r);
                  return <li key={r.why} className={hit ? "hit" : ""}><Icon name={hit ? "clock" : "check"} size={15} /><span>{r.why}{hit && <b> (true now)</b>}</span></li>;
                })}
              </ul>
              <p className="lk-sub">We compiled these written rules in your browser and got exactly the circuit stored on chain, gate for gate.</p>
            </section>
          ) : (
            <p className="lk-sub">This is not one of the circuits Latchkey ships, so we cannot show its rules in words. The answer above is still checked gate by gate.</p>
          )}

          <ul className="lk-vf-meta">
            <li>{circuit.gateCount} NAND gates, {circuit.nIn} facts in, {circuit.nOut} answer out.</li>
            {sameCircuit !== undefined && (
              <li className={sameCircuit ? "" : "bad"}>
                {sameCircuit ? "It is the same circuit the vault chose: its fingerprint has not changed." : "The circuit has changed since the vault chose it, so the vault treats its answer as no."}
              </li>
            )}
            <li>
              {linkable ? <a href={`${explorer}/address/${policy.processor}`} target="_blank" rel="noreferrer">The processor on OKLink <Icon name="external" size={12} /></a> : <span>Processor <code>{policy.processor.slice(0, 10)}…</code></span>}
              {" · "}
              {tx && linkable ? <a href={`${explorer}/tx/${tx}`} target="_blank" rel="noreferrer">Circuit {policy.circuit} taped out <Icon name="external" size={12} /></a> : <span>Circuit {policy.circuit}</span>}
            </li>
          </ul>
        </>
      )}
    </div>
    </AutoHeight>
  );
}

function Answer({ v }: { v: number | null }) {
  if (v === null) return <Skeleton h={22} w={120} />;
  return v === 1
    ? <b className="lk-vf-ans ok lk-swap"><Icon name="send" size={16} /> Fast lane allowed</b>
    : <b className="lk-vf-ans hold lk-swap"><Icon name="clock" size={16} /> Must wait</b>;
}

function NoPolicy() {
  return (
    <div className="lk-vf">
      <p className="lk-vf-lead"><b>This vault does not use an extra rule.</b> Its own checks decide alone: a saved address, room in today's limit, and no look-alike.</p>
      <p className="lk-sub">A vault can also name a TapeOut circuit on X Layer, a tiny program made of logic gates that anyone can read. Before every fast send the vault would hand it eight facts (is it big, is it the first payment, is it a look-alike, and so on) and the circuit answers yes or no. It can only make the vault stricter, never looser, and this screen would let you check each answer in your own browser.</p>
    </div>
  );
}

// ------------------------------------------------------------------ the diagram
const COL = 17, ROW = 26, LEFT = 76, TOP = 14; // tight columns keep the labels readable on a phone

/** Inputs on the left, each gate a dot placed by its depth, the answer on the right. Lit means 1. */
export function GateDiagram({ gates, nIn, signals }: { gates: Gate[]; nIn: number; signals: number[] }) {
  const layout = useMemo(() => {
    const d = depths(gates, nIn);
    const maxD = Math.max(1, ...d);
    const cols: number[][] = Array.from({ length: maxD + 1 }, () => []);
    for (let s = 2; s < d.length; s++) cols[d[s]].push(s);
    const rows = Math.max(...cols.map((c) => c.length));
    const h = TOP * 2 + (rows - 1) * ROW;
    const pos = new Map<number, [number, number]>();
    cols.forEach((c, x) => c.forEach((s, i) => {
      const y = TOP + (h - TOP * 2) * (c.length === 1 ? 0.5 : i / (c.length - 1));
      pos.set(s, [LEFT + x * COL, y]);
    }));
    return { pos, w: LEFT + maxD * COL + 46, h, d };
  }, [gates, nIn]);
  if (gates.length > 300) return <p className="lk-sub">This circuit has {gates.length} gates, too many to draw here.</p>;
  const { pos, w, h, d } = layout;
  const out = 2 + nIn + gates.length - 1;
  const outOn = signals[out] === 1;
  const [ox, oy] = pos.get(out)!;
  return (
    <figure className="lk-vf-fig">
      <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`Circuit diagram: ${gates.length} gates. The answer is ${outOn ? "1, fast lane allowed" : "0, must wait"}.`}>
        {gates.map(([a, b], i) => {
          const s = 2 + nIn + i, [x, y] = pos.get(s)!;
          return [a, b].filter((src, k) => src >= 2 && (k === 0 || b !== a)).map((src) => {
            const [sx, sy] = pos.get(src)!;
            const mx = (sx + x) / 2;
            return <path key={`${i}-${src}`} d={`M${sx},${sy} C${mx},${sy} ${mx},${y} ${x},${y}`} className={"lk-vf-w" + (signals[src] ? " on" : "")} style={{ transitionDelay: `${d[src] * 50}ms` }} />;
          });
        })}
        <path d={`M${ox},${oy} L${w - 22},${oy}`} className={"lk-vf-w" + (outOn ? " on" : "")} />
        {Array.from({ length: nIn }, (_, i) => {
          const [x, y] = pos.get(2 + i)!;
          const on = signals[2 + i] === 1;
          return (
            <g key={i}>
              <text x={x - 10} y={y + 4} textAnchor="end" className={"lk-vf-t" + (on ? " on" : "")}>{FACTS[INPUTS[i]]?.short ?? `in ${i}`}</text>
              <circle cx={x} cy={y} r={5.5} className={"lk-vf-in" + (on ? " on" : "")} />
            </g>
          );
        })}
        {gates.map((_, i) => {
          const s = 2 + nIn + i, [x, y] = pos.get(s)!;
          return <circle key={s} cx={x} cy={y} r={4} className={"lk-vf-g" + (signals[s] ? " on" : "")} style={{ transitionDelay: `${d[s] * 50}ms` }}><title>{`Gate ${i + 1}: ${signals[s]}`}</title></circle>;
        })}
        <circle cx={w - 13} cy={oy} r={9} className={"lk-vf-out" + (outOn ? " ok" : " hold")} />
        <text x={w - 13} y={oy + 4} textAnchor="middle" className="lk-vf-ot">{outOn ? "1" : "0"}</text>
      </svg>
      <figcaption className="lk-sub">Each dot is a NAND gate. Filled dots and lines carry a 1. Right: 1 lets the send go now, 0 makes it wait.</figcaption>
    </figure>
  );
}

/** A button that opens the check inline, for the send review. */
export function VerifyToggle({ fast, children }: { fast: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="lk-vf-wrap">
      <Button size="sm" variant="ghost" icon={open ? "x" : "eye"} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {open ? "Hide the check" : fast ? "Why right away? Check it" : "Why does it wait? Check it"}
      </Button>
      <Reveal show={open}>{children}</Reveal>
    </div>
  );
}
