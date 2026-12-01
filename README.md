# Latchkey

A vault on X Layer for people who hold their own crypto. It holds funds behind rules: saved recipients only, a daily cap, capped and expiring app approvals, and a waiting period with a second key that can cancel. Entry for the **X Layer TapeOut Accelerate** hackathon.

| | |
|---|---|
| Problem area | Wallet drains, bad approvals and look-alike (poisoned) addresses |
| Status | **Working demo on the X Layer test network.** Not audited. Do not put real savings in it. |
| Live | https://themrbads.github.io/xlayer-hackathon/ (home page), `/app/` (the app, opens the test network), `/design/` (design system) |
| Demo vault | `0xe0C9E3669439AC6A7f17D5C427A14ea1f0966338` on X Layer testnet (chain 1952), made with throwaway keys and free test OKB |
| Deadline | 7 Dec 2026, 23:59 UTC (provisional) |
| Prize pool | 100,000 USDT |

## How we got here

We did not invent the problem. We read 1,172 Reddit threads closely (465 were real victim incidents), counted the three parts separately and chose to build one guard for all three. The counts are a floor, the sample leans towards hardware-wallet and scam communities, and losses are unverified.

- Team wiki (private, shared with the team): https://github.com/themrbads/xlayer-hackathon-wiki
- Local folder, if you have access: `../xlayer-hackathon-wiki` (sibling of this folder)
- Start with `wiki/agent-start-here.md`, then `wiki/status.md` and `wiki/decision-log.md`.

## What is in this repo

| Path | What |
|---|---|
| `contracts/` | The vault (`Latchkey.sol`, Solidity 0.8.24), tests (41, plus 3 that run against a copy of X Layer mainnet with `FORK=1`), and the deploy script. Public details of the demo vault are in `contracts/deployments/` |
| `app/` | The website (Vite, React, TypeScript, viem). Static files, no server, holds no keys. Browser test in `app/e2e/` |
| `agent/` | Agent mode: an MCP server that lets an AI agent run a vault with the owner key, and the prompt-injection demo |
| `alerts/` | A small watcher that sends Telegram messages when the vault queues, cancels, freezes or changes something |
| `docs/` | Pointer to the wiki |
| `AGENTS.md`, `CLAUDE.md` | Rules for AI agents (same content) |
| `CONTRIBUTING.md` | How the team works together |

## Agent mode

Prompt-injected agents are the new drained wallets. In agent mode an AI agent holds the owner key and a human holds the guardian key: the agent can pay saved addresses within the daily limit, and everything else waits for the human (look-alike addresses are held until the human releases them). `agent/` has an MCP server so Claude Desktop, Cursor or any MCP app can run a vault, and a demo where an email tricks the agent into sending the whole vault to a look-alike address, and nothing is lost. See [`agent/README.md`](agent/README.md).

## Optional TapeOut circuit rule

A vault can name one TapeOut circuit on X Layer mainnet as an extra check on fast sends. It can only make the vault stricter. It is tested against the real NAND and XOR circuits on a mainnet copy. TapeOut is not on the test network, so the live demo does not use it.

## Honest limits

- The contract is not audited.
- It holds the native coin and standard tokens only.
- It protects only the money inside the vault. If both keys are stolen, it cannot help.

## What we must submit (from the hackathon rules)

A project description (who it is for, how we reach them, how it makes money), a live app, this GitHub repo, a demo video of about 3 minutes, and details of how TapeOut and X Layer are used. See `wiki/hackathon-brief.md` in the wiki repo.
