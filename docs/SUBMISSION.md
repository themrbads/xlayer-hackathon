# Latchkey: submission draft

Draft answers for every field of the X Layer TapeOut Accelerate submission form (deadline 7 Dec 2026, 23:59 UTC, provisional). Copy each block into the form. Fill the `TODO` items after the mainnet deploy.

- Status: draft, 1 Dec 2026
- Owner: the team. Check every `TODO` and every number before submitting.
- Labels, as the project rules ask: **[E] Evidence** (with a source), **[I] Interpretation** (our reading of the evidence), **[A] Assumption** (not tested yet). The form itself does not need the labels; strip them when you paste if the field is short, but keep the wording honest.

## Quick facts

| Field | Answer |
|---|---|
| Project name | Latchkey |
| One line | A crypto vault on X Layer that makes thieves wait: money leaves fast only to people you chose, everything else waits and a second key can cancel it. |
| Live link | https://themrbads.github.io/xlayer-hackathon/ (home page), https://themrbads.github.io/xlayer-hackathon/app/ (the app) |
| GitHub | https://github.com/themrbads/xlayer-hackathon |
| Demo video | `TODO: link (YouTube unlisted or Google Drive, set to "anyone with the link")` |
| TapeOut processor | "Latchkey Policy" on X Layer mainnet: `0x7063174C5e69badD8B98B9dEc2a538cfFbaC4C7a` |
| Circuit IDs | Latchkey Standard: **#1** (24 NAND gates, the live vault's policy). Latchkey Strict: **#2** (16 NAND gates) |
| Mainnet vault | `0x8D76ad53B6c0a6bAB28BB7c4660D4786C9289625`, chain 196 ([Sourcify exact match](https://repo.sourcify.dev/196/0x8D76ad53B6c0a6bAB28BB7c4660D4786C9289625)) |
| Test-network demo vault | `0xe0C9E3669439AC6A7f17D5C427A14ea1f0966338`, X Layer test network (chain 1952), first version of the contract, throwaway keys |
| Category | Application (security / wallets), with our own circuit design |

---

## 1. Project description (short, about 250 words)

> Paste this into the main description field. 249 words. The circuit sentence is only true once the mainnet deploy is done; until then write "will run through ... (going live this week)". "Time, and someone who can say no" is our reading of the threads [I], not a quote.

Latchkey is a vault on X Layer that makes thieves wait. It adds the one thing victims say they lacked: time, and someone who can say no.

Money leaves fast only to addresses you saved, up to a daily limit. Everything else, a new address, a big amount or a new app approval, waits in a line, 24 hours by default. A second key, the guardian on your phone, gets a Telegram alert and can cancel it. Unlimited token approvals are refused; every approval has a cap and an end date. A send to a look-alike address, the address-poisoning trick where the first and last 4 characters match one you know, is held by the contract itself until the guardian releases it. Agent mode lets an AI agent hold the owner key while a person holds the guardian key, so a tricked agent cannot drain it.

The "fast or wait" decision runs through our own public TapeOut circuit on X Layer mainnet. The vault turns eight facts about a send into one byte and asks the circuit. Anyone can re-run it on all 256 inputs, and it can only make the vault stricter.

We started from evidence, not an idea: we read 1,172 Reddit threads and found 465 real victim incidents, including at least 182 drains, 52 bad approvals and 47 look-alike sends.

It is free for individuals. Revenue would come from a paid guardian service, team and agent plans, and a kit for wallets. Unaudited: small amounts only.

## 2. Project description (longer version)

> For a "details" field, the README, or the Demo Day handout.

### The problem

- [E] We read 1,172 Reddit threads closely and coded them by hand; 465 described a real victim incident. At least 182 were wallet drains, 52 bad approvals and 47 look-alike or wrong-address sends. 323 of the 465 were not recovered, and 67 involved a hardware wallet that still lost funds. Source: team wiki, `wiki/problem-study.md`. The counts are lower bounds: the sample leans towards hardware-wallet and scam communities, and losses are what posters said, not checked.
- [E] Victims describe speed. Quoted word for word, usernames removed: "they drained my account within five minutes" (r/ledgerwallet, Jul 2026); "Seconds later my account was 100% drained" (r/ledgerwallet, Feb 2026); "I didn't notice because the first and last 4 chars are the same" (r/ledgerwallet, May 2025).
- [I] Most wallet security tools warn before you sign. Once a thief has the key, or the owner has been tricked into one bad action, a warning is too late. What is missing is a pause that someone else can act on.

### What Latchkey does

A smart-contract vault with two keys: the **owner** (your normal wallet, or an AI agent) and the **guardian** (a second wallet, for example on your phone, or a person you trust). Ten rules, all enforced by the contract:

1. **Saved addresses.** A new address only becomes usable after the wait.
2. **Daily cap per coin.** The most that can leave quickly each day.
3. **Safe approvals.** Every token approval has a maximum and an end date. Unlimited is refused.
4. **Waiting line.** Anything unusual waits (24 h by default, 2 min in our demos). Either key can cancel. After the wait anyone can run it, for 7 days.
5. **Freeze.** Either key freezes in one step. Unfreezing needs both.
6. **Rule changes wait too.** Loosening anything goes through the line. Tightening is instant.
7. **No signature spending.** The vault accepts no off-chain signatures (no ERC-1271).
8. **A public policy circuit.** Before a fast send, the vault asks our TapeOut circuit. It can only make the vault stricter. If it fails or its gates change, sends wait.
9. **Look-alikes are held.** An address that shares the first 4 and last 4 hex characters with a saved address or past payee never goes fast. The send is held until the guardian releases it; the wait ending is not enough.
10. **Agent mode.** An AI agent holds the owner key, a person holds the guardian key. Every approval the agent asks for waits. Either key turns agent mode on at once; turning it off waits.

Around the contract:

- **Web app** (static, runs in the browser, never holds a key): create a vault, send, approve with limits, watch the line with a countdown, cancel, release, freeze. Phone-friendly, so the guardian can act from a phone wallet's browser. It compares every pasted address with the ones you know and shows the difference.
- **Telegram alerts**: a small watcher sends "ACTION WAITING" with a link the moment anything is queued, cancelled, held, frozen or changed.
- **Agent tool** [E, built 1 Dec 2026, `agent/`]: an MCP server (the usual way AI assistants call tools) so an agent can use a Latchkey vault, and a prompt-injection demo.

### Proof that it works

- [E] 62 contract tests pass, plus 3 that run against the real TapeOut circuits on a copy of X Layer mainnet (`cd contracts && npx hardhat test`, and `FORK=1 npx hardhat test test/fork.test.js`, run 1 Dec 2026). They include the attacks from the Reddit threads (look-alike, drainer approval, stolen owner key, stolen guardian key, signature tricks) and a prompt-injected agent that tries to drain the vault.
- [E] The app has 24 unit tests and an end-to-end browser test in real Chrome (`app/e2e/smoke.mjs`). The alert watcher has 7 tests.
- [E] Our two circuits were checked on all 256 inputs, first against the written rules, then on the real TapeOut processor during a rehearsal on a copy of X Layer mainnet (1 Dec 2026).
- [E] On the test-network demo vault, a real queued send produced a real Telegram alert (30 Nov 2026, team wiki status page).

### Honest limits

- [E] The contract is not audited. Use small amounts only.
- [E] It holds the native coin (OKB) and standard tokens. No NFTs.
- [E] It protects only the money inside the vault. If a thief has both keys, it cannot help.
- [E] TapeOut is not on the X Layer test network, so the free demo vault there does not use a circuit. The circuit runs on mainnet.
- [A] The 24-hour default is a guess at the right balance between safety and convenience. We have not tested it with users.

## 3. Target users

| Who | Why they need it | Label |
|---|---|---|
| People who hold their own crypto (self-custody), especially those who have been scammed once or fear it | They are the victims in the threads we read. A hardware wallet did not save 67 of them. | [E] study counts; [I] that they would use a vault |
| People who let an AI agent spend for them | Agents read untrusted web pages and messages; one prompt injection can turn into a payment. Agent mode keeps a human veto. | [I] growing use case; [A] demand not measured |
| Small teams, DAOs and families who share funds | A second key and a waiting line fit "two people must agree" without a full multisig on every payment. | [A] not measured |
| Wallets and agent platforms (business users) | They can offer "safe mode" or "agent spending limits" to their users without building it. | [A] not measured |

**First users we would go after:** [A] X Layer and OKX Wallet users with a balance worth protecting, and builders who are giving agents wallets on X Layer.

## 4. Distribution plan (how we reach users)

All [A] unless marked, because we have no users yet.

1. **Built-in invite loop.** [I] Every vault needs a guardian, so every new user brings in a second person (a partner, a friend, a teammate) who sees the product working on their phone.
2. **Where victims ask for help.** [E] The threads we studied are in public help communities (r/CryptoHelp, r/ledgerwallet, r/Metamask and others). [A] A plain guide ("how to make a thief wait") posted as help, not as ads, can reach people right after a near miss, when they are most willing to change.
3. **X Layer and OKX ecosystem.** [E] The hackathon offers official X Layer PR support and collaboration with X Layer and TapeOut for winners (rules briefing). [A] A listing in the X Layer ecosystem pages and OKX Wallet's discovery surfaces would reach users already on the chain.
4. **Agent builders.** [A] Publish the MCP server in MCP directories and as a plug-in for agent frameworks, so "give your agent a wallet with a human veto" is one install.
5. **Wallets and platforms (B2B).** [A] Offer the contract and app as a kit; each partner brings its own users.
6. **Telegram.** [A] The alert bot is itself a channel: guardians see the Latchkey name every time it protects someone.

## 5. Business model

[A] Everything in this section is an assumption. We have no users and no pricing evidence yet.

| Offer | Who pays | How | Why it can work |
|---|---|---|---|
| Latchkey for individuals | Nobody | Free: open-source contract, free app, self-run alerts | Trust and adoption come first; the core safety must not sit behind a paywall. |
| Guardian service | Individuals | Monthly fee, for example a few dollars per vault [A] | A hosted watcher that never sleeps, alerts on several channels, and an optional trained person as a backup guardian. [E] A stolen guardian key alone cannot move funds (contract test), so a service can hold that key without custody of the money. |
| Team and agent plans | Teams, agent builders | Per seat or per agent, monthly [A] | Several vaults, limits per agent, activity export, shared dashboards. |
| Kit for wallets and agent platforms | Businesses | Licence or per-active-vault fee [A] | They add "safe mode" or "agent spending limits" without building and testing it themselves. |
| Paid custom policy circuits | Teams, platforms | One-off fee per custom circuit [A] | Our compiler turns plain rules into a TapeOut circuit; a team can ask for its own rules ("no first payments over $500 on weekends") and get a public, checkable circuit. |

**Not planned:** a fee on every send. [I] A security product that takes a cut of each payment gives users a reason to route around it.

## 6. Why people keep using it

- [I] **The money lives there.** A vault is where savings sit, not a one-off tool. Moving out means giving up the protection.
- [I] **Normal use stays fast.** Paying saved addresses inside the daily limit is instant, so day-to-day use has no friction; only the unusual waits.
- [I] **It gets smoother over time.** The vault remembers who you paid, so with our Standard circuit repeat payments go fast while first payments wait.
- [I] **Alerts are a reason to come back.** Every queued action reaches the guardian's phone, so both people see it working.
- [I] **The guardian relationship.** Two people set it up together; it becomes a shared habit, like a joint account.
- [A] **Agents need it continuously.** An agent with a wallet makes payments every day; the human veto is needed for as long as the agent runs.

## 7. TapeOut and X Layer integration

What we use, and how. This answers both "Ecosystem integration" and "Technical details" on the form.

### Our own TapeOut processor and circuits (TapeOut circuits + TapeOut contracts)

- [E] **Our own processor.** The deploy script calls the TapeOut factory (`0x1f09DAeFA827f02CBb40967cc91b259763760761`, X Layer mainnet) `createCPU("Latchkey Policy", "LATCH", ...)`, paying the 0.1 BEM fee, then mints NAND transistors on it. Source: `contracts/scripts/mainnet.js`.
- [E] **Our own circuits, compiled from plain rules.** `contracts/circuits/policy.js` writes the policy as sentences ("the fast lane closes if an AI agent pays an address for the first time") and compiles them to a NAND-only TAP-02 netlist. Latchkey Standard has 24 NAND gates, Latchkey Strict 16. Each takes 8 input bits and returns 1 bit.
- [E] **Checked before publishing.** The script checks the compiled gates against the written rules on all 256 inputs, tapes out both circuits (0.0013 OKB each), reads back `circuitInfo` and `netlist` from the chain, and runs `eval` on the real processor for all 256 inputs before it deploys the vault.
- [E] **Rehearsed.** On 1 Dec 2026 the whole script ran on a copy of X Layer mainnet: processor made, circuits published, all 256 inputs verified on the real processor, vault deployed. Cost about 0.11 BEM plus about 0.009 OKB.
- [E] Deployed 1 Dec 2026 (`contracts/deployments/xlayer.json`): processor, both circuits checked on all 256 inputs on chain, vault verified on Sourcify. Cost about 0.0027 OKB and 0.11 BEM.

### The vault calls the circuit on every fast send (TapeOut contracts, on chain)

- [E] Before a send or approval takes the fast lane, `Latchkey.sol` builds one byte of facts: more than half the vault, never paid before, looks like a known address, over half of today's limit, saved less than 7 days ago, an approval, the owner is an AI agent, unfrozen in the last day. It calls `eval(circuitId, byte)` on the processor. 1 means go now, 0 means wait.
- [E] **Fails closed.** The vault stores the keccak hash of the circuit's netlist when the policy is set. If the netlist changes, or `eval` reverts, the answer is "wait". The circuit is asked only after the vault's own checks pass, so it can only make the vault stricter (contract tests "fails closed" and "a circuit can only add limits").
- [E] **Anyone can check a decision.** `policyInputs(token, to, amount, isApproval)` is a public view, so anyone can read the byte the vault would send and call `eval` themselves on an explorer.
- [E] Changing the policy goes through the waiting line, like any loosening.

### X Layer on-chain data

- [E] The app reads everything from X Layer itself, with no server of ours: saved addresses, payees, tokens, approvals and the waiting line come from view functions (`savedList`, `payeeList`, `tokenList`, `approvalList`, `getActions`), and history from a `Trail` event that links each block with vault events to the previous one, so even an old vault loads in a few calls.
- [E] The Telegram watcher reads the vault's events (`Queued`, `Cancelled`, `LookalikeHeld`, `Frozen`, `AgentModeSet` and others) from X Layer and turns them into messages.
- [E] The X Layer test network (chain 1952) is our free practice area; X Layer mainnet (chain 196) is where TapeOut and our circuits live.

### What we did not use

- [E] DeWEB: we host the app on GitHub Pages for now (decision D9 in the team wiki: DeWEB needs a mainnet container and our app reads the chain through public RPC servers).
- FabX, TapeCode, TapeKit, TapeSend: not used directly. `TODO: if we use TapeKit or DeWEB before submitting, add it here.`

## 8. Technical details (form fields)

| Field | Value |
|---|---|
| Processor contract address | `0x7063174C5e69badD8B98B9dEc2a538cfFbaC4C7a` (X Layer mainnet, chain 196) |
| Circuit ID(s) | Standard **#1**, Strict **#2** |
| Processor creation tx | https://www.oklink.com/x-layer/evm/tx/0xb3fafb98d74690b51251494277b1460eeed564a0bc14edc2b5d3e110d9d477a1 |
| Tape-out txs | Standard: https://www.oklink.com/x-layer/evm/tx/0x6d4e252e9624c6daba0cd5d9571abd1eafeeacb6e5a1286e04d525fdbcbbf409 · Strict: https://www.oklink.com/x-layer/evm/tx/0x65065c6b4f7a0b55f838a09dfe0ef241a4460034556617774444cf1fd2ae2789 |
| Vault contract (mainnet) | `0x8D76ad53B6c0a6bAB28BB7c4660D4786C9289625` deployed with Standard as its policy; deploy tx https://www.oklink.com/x-layer/evm/tx/0x0e91a9dc382890c417b476ca79db127255009deb381249cb000494e2086f45fb |
| Vault source verified | https://repo.sourcify.dev/196/0x8D76ad53B6c0a6bAB28BB7c4660D4786C9289625 (exact match, creation and runtime) |
| Test-network demo vault | `0xe0C9E3669439AC6A7f17D5C427A14ea1f0966338` (chain 1952), deploy tx `0xac94b804b060efb7fdfe0fad4cf941b965bb380c68759428eef88a3624004dc9` |
| App link | https://themrbads.github.io/xlayer-hackathon/app/ |
| Open the mainnet vault in the app | https://themrbads.github.io/xlayer-hackathon/app/?v=0x8D76ad53B6c0a6bAB28BB7c4660D4786C9289625&b=77395897&n=196 |
| TapeOut factory used | `0x1f09DAeFA827f02CBb40967cc91b259763760761` |
| BEM token (fees) | `0x60e62Efa9405d6873C5deaBD4E6CC91c25363952` |
| Contract language | Solidity 0.8.24, Hardhat |
| App | Vite, React, TypeScript, viem; static files |

## 9. Links

- Home page: https://themrbads.github.io/xlayer-hackathon/
- App: https://themrbads.github.io/xlayer-hackathon/app/
- Design system: https://themrbads.github.io/xlayer-hackathon/design/
- Code: https://github.com/themrbads/xlayer-hackathon
- Contract: `contracts/contracts/Latchkey.sol`
- Policy circuits: `contracts/circuits/policy.js` (run `node contracts/circuits/policy.js`)
- Mainnet deploy script: `contracts/scripts/mainnet.js`
- Video: `TODO`
- Demo video script: [DEMO-VIDEO.md](DEMO-VIDEO.md)

## 10. What was built during the hackathon

[E] All of it. The repo started on 29 Nov 2026 with docs only (git history). Built since: the study (1,172 threads), the vault contract and 62 tests, the app, the alert watcher, the landing page and design system, contract v2 (look-alike hold, agent mode, fast loading) and our two TapeOut circuits with their compiler and deploy script.

## For the team, not for the form

- **How we differ from the closest entry.** [E] CircuitWill (github.com/Tolex081/circuitwill) is live on mainnet with a daily limit, trusted recipients, approval for big payments, freeze and its own circuits (team wiki, decision D11). [I] Our differences to stress in the video and at Demo Day, without naming them: a guardian who can cancel a send that is already in flight, capped and expiring approvals, the on-chain look-alike hold, Telegram alerts, agent mode, and evidence from real victims. Do not name other entries on the landing page or in the form.
- **Before submitting:** run the mainnet deploy, fill every `TODO`, rebuild the site so the landing page shows the processor and circuit IDs (it reads `contracts/deployments/xlayer.json` at build time), re-run all tests and update the counts here, re-scan the repo for secrets, check eligibility (see `wiki/status.md`).
