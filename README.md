# Latchkey

A vault on X Layer for people who hold their own crypto, and for the AI agents that spend for them. It holds funds behind rules: saved recipients only, a daily cap, capped and expiring app approvals, a waiting period with a second key that can cancel, and a hold on look-alike addresses. Whether a send may skip the wait is decided by our own public TapeOut circuit. Entry for the **X Layer TapeOut Accelerate** hackathon.

| | |
|---|---|
| Problem area | Wallet drains, bad approvals and look-alike (poisoned) addresses |
| Status | **Contract v2, working demo.** Not audited. Small amounts only. |
| Live | https://themrbads.github.io/xlayer-hackathon/ (home page), `/app/` (the app), `/design/` (design system) |
| Live vault (mainnet) | `0x8D76ad53B6c0a6bAB28BB7c4660D4786C9289625` on X Layer mainnet (chain 196), policy = our TapeOut circuit #1 on processor `0x7063174C5e69badD8B98B9dEc2a538cfFbaC4C7a`. [Open in the app](https://themrbads.github.io/xlayer-hackathon/app/?v=0x8D76ad53B6c0a6bAB28BB7c4660D4786C9289625&b=77395897&n=196) · [Sourcify exact match](https://repo.sourcify.dev/196/0x8D76ad53B6c0a6bAB28BB7c4660D4786C9289625). Unaudited, small amounts only |
| Demo vault (test network) | `0xe0C9E3669439AC6A7f17D5C427A14ea1f0966338` on X Layer testnet (chain 1952), first version of the contract, throwaway keys and free test OKB |
| TapeOut on mainnet | Our processor "Latchkey Policy" with two circuits, Standard and Strict. Deploy script rehearsed on a mainnet copy; going live on X Layer mainnet this week. Addresses will be in `contracts/deployments/xlayer.json` |
| Submission draft | [docs/SUBMISSION.md](docs/SUBMISSION.md) and the video script [docs/DEMO-VIDEO.md](docs/DEMO-VIDEO.md) |
| Deadline | 7 Dec 2026, 23:59 UTC (provisional) |

## What is new in v2 (1 Dec 2026)

- **Look-alike hold, in the contract.** A send to an address that shares the first 4 and last 4 hex characters with a saved address or a past payee never goes fast. It is held until the guardian releases it, even after the wait ends. Saving such an address is flagged too. This is the address-poisoning trick, caught on chain, not only in the app.
- **Agent mode.** An AI agent can hold the owner key while a person holds the guardian key. Every approval the agent asks for waits. Either key turns agent mode on at once; turning it off waits. `agent/` has an MCP server so AI apps can use a vault, and a prompt-injection demo: a real model fell for a poisoned invoice email, and the vault held the send (`pnpm demo:local --llm --mcp`).
- **Our own TapeOut policy circuits.** "Latchkey Standard" (24 NAND gates) and "Latchkey Strict" (16 NAND gates), written as plain rules in `contracts/circuits/policy.js`, compiled to TapeOut netlists and checked on all 256 inputs. They run on our own processor "Latchkey Policy" on X Layer mainnet.
- **Fast loading, forever.** The vault keeps lists (saved addresses, payees, tokens, approvals, the waiting line) and a `Trail` event that links each block with vault events to the one before. The app no longer replays the whole history, so an old vault opens as fast as a new one.
- **Alerts** now also cover held look-alikes and agent mode.

## How TapeOut is used

TapeOut lets anyone publish a small logic circuit on X Layer, built from NAND gates, and run it on the chain.

1. **We wrote the policy as sentences.** For example "the fast lane closes if an AI agent pays an address for the first time". `contracts/circuits/policy.js` compiles them to a NAND-only netlist (TapeOut format TAP-02) and checks the result against the sentences on all 256 possible inputs.
2. **We publish it on our own processor.** `contracts/scripts/mainnet.js` creates the processor "Latchkey Policy" with the TapeOut factory, mints NAND transistors, tapes out both circuits, reads them back and runs `eval` on the real processor for all 256 inputs, then deploys a vault that uses Standard. Rehearsed on a copy of mainnet on 1 Dec 2026: cost about 0.11 BEM plus 0.009 OKB.
3. **The vault asks the circuit before every fast send.** It packs eight facts into one byte (more than half the vault, never paid before, looks like a known address, over half of today's limit, saved less than 7 days ago, an approval, the owner is an agent, unfrozen in the last day) and calls `eval`. 1 is go now, 0 is wait.
4. **It can only make the vault stricter.** The circuit is asked only after the vault's own checks pass. If `eval` fails, or the circuit's netlist changed since it was set, the send waits. Changing the policy goes through the waiting line.
5. **Anyone can check it.** `policyInputs(...)` on the vault shows the byte; `eval(circuit, byte)` on the processor shows the answer. The command is in [docs/DEMO-VIDEO.md](docs/DEMO-VIDEO.md), shot 8.

TapeOut is not on the X Layer test network, so the free test-network demo vault runs without a circuit.

## Judge quick-start (about 2 minutes)

1. **Home page (30 s):** https://themrbads.github.io/xlayer-hackathon/ . Read the problem quotes (real Reddit posts), then press "Send" in "Try a send" with "A look-alike of Mum". It is a simulation of the rules, not the chain.
2. **The demo vault (30 s):** press "Try the demo vault". It opens a real vault on the X Layer test network, read straight from the chain. Look at Saved addresses, Activity and Keys and rules. (Note for the team, 1 Dec 2026: the current app cannot read the old version-1 demo vault; it shows "Could not read this vault". The demo vault must be redeployed with contract v2 and its address updated on the home page before judges see this.)
3. **The circuit (30 s):** in a terminal, `git clone https://github.com/themrbads/xlayer-hackathon && cd xlayer-hackathon/contracts && node circuits/policy.js`. Both circuits print "256/256 inputs match the rules". No install needed for this step.
4. **The tests (30 s):** `pnpm install && npx hardhat test` in `contracts/`. 62 passing, including the attacks from the Reddit threads, the held look-alike and the prompt-injected agent.

To try the full flow yourself (create, send, wait, cancel as the guardian), open `/app/` with two wallets on the X Layer test network and free faucet OKB, or follow the local-node steps below.

## Tests

Run on 1 Dec 2026 on this branch.

| Part | Command | Result |
|---|---|---|
| Contract | `cd contracts && npx hardhat test` | **62 passing**, 3 pending (the pending ones need a mainnet copy) |
| Contract on a copy of X Layer mainnet | `cd contracts && FORK=1 npx hardhat test test/fork.test.js` | **3 passing**: the real TapeOut NAND and XOR circuits, about 87,000 gas per check |
| Policy circuits | `cd contracts && node circuits/policy.js` | Standard 24 NAND, Strict 16 NAND, **256/256** inputs each |
| App unit tests | `cd app && npx vitest run` | **24 passing** (4 files) |
| App in a real browser | see "Run it locally" | `E2E OK` (create, look-alike warning, fast send, wait, guardian cancel, held look-alike released, freeze, unlimited approval refused) |
| Alert watcher | `cd alerts && npx vitest run` | **7 passing** |

## Run it locally

You need Node 22 or newer, pnpm and Google Chrome (the browser scripts use the installed Chrome; they never download a browser).

```sh
cd contracts && pnpm install && npx hardhat node --port 8549      # terminal 1: a local test chain
cd app && pnpm install && npx vite build && npx vite preview --host 127.0.0.1 --port 4177   # terminal 2
cd app && RPC=http://127.0.0.1:8549 APP="http://127.0.0.1:4177/app/?n=31337" node e2e/smoke.mjs   # browser test
cd app && node e2e/capture.mjs                                    # records demo clips into app/e2e/videos/
```

`capture.mjs` records six short clips (create a vault, fast send, waiting send, guardian cancel on a phone-sized screen, look-alike held and released, freeze). The clips and screenshots are git-ignored; never commit them.

## What is in this repo

| Path | What |
|---|---|
| `contracts/` | The vault (`Latchkey.sol`, Solidity 0.8.24), the policy circuits and their compiler (`circuits/policy.js`), tests, and deploy scripts (`scripts/deploy.js` for the test network, `scripts/mainnet.js` for our TapeOut processor, circuits and vault). Public details of deployed vaults are in `contracts/deployments/` |
| `app/` | The website (Vite, React, TypeScript, viem). Static files, no server, holds no keys. Browser test and clip recorder in `app/e2e/` |
| `alerts/` | A small watcher that sends Telegram messages when the vault queues, holds, cancels, freezes or changes something |
| `agent/` | Agent mode: an MCP server that lets an AI agent run a vault with the owner key, and the prompt-injection demo |
| `docs/` | Submission draft, demo video script, pointer to the wiki |
| `AGENTS.md`, `CLAUDE.md` | Rules for AI agents (same content) |
| `CONTRIBUTING.md` | How the team works together |

## Agent mode

Prompt-injected agents are the new drained wallets. In agent mode an AI agent holds the owner key and a human holds the guardian key: the agent can pay saved addresses within the daily limit, and everything else waits for the human (look-alike addresses are held until the human releases them). `agent/` has an MCP server so Claude Desktop, Cursor or any MCP app can run a vault, and a demo where an email tricks the agent into sending the whole vault to a look-alike address, and nothing is lost (`cd agent && pnpm demo:local --llm --mcp`). See [`agent/README.md`](agent/README.md).

## How we got here

We did not invent the problem. We read 1,172 Reddit threads closely; 465 were real victim incidents, including at least 182 drains, 52 bad approvals and 47 look-alike or wrong-address sends, and 323 were not recovered. We chose to build one guard for all three. The counts are a floor, the sample leans towards hardware-wallet and scam communities, and losses are unverified.

- Team wiki (private, shared with the team): https://github.com/themrbads/xlayer-hackathon-wiki
- Local folder, if you have access: `../xlayer-hackathon-wiki` (sibling of this folder)
- Start with `wiki/agent-start-here.md`, then `wiki/status.md` and `wiki/decision-log.md`.

## Honest limits

- The contract is not audited. Small amounts only.
- It holds the native coin and standard tokens only. No NFTs.
- It protects only the money inside the vault. If both keys are stolen, or an agent and its guardian are both tricked, it cannot help.
- The test-network demo vault runs the first version of the contract and no circuit (TapeOut is not on the test network).
