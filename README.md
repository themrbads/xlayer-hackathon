# Latchkey

A vault on X Layer for people who hold their own crypto. It holds funds behind rules: saved recipients only, a daily cap, capped and expiring app approvals, and a waiting period with a second key that can cancel. Entry for the **X Layer TapeOut Accelerate** hackathon.

| | |
|---|---|
| Problem area | Wallet drains, bad approvals and look-alike (poisoned) addresses |
| Status | **Planning done, build starting.** No application code yet. The contract will be unaudited. |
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
| `docs/` | Pointer to the wiki. Project docs will grow here once a solution exists |
| `AGENTS.md`, `CLAUDE.md` | Rules for AI agents (same content) |
| `CONTRIBUTING.md` | How the team works together |

## What we must submit (from the hackathon rules)

A project description (who it is for, how we reach them, how it makes money), a live app, this GitHub repo, a demo video of about 3 minutes, and details of how TapeOut and X Layer are used. See `wiki/hackathon-brief.md` in the wiki repo.
