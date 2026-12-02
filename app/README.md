# Latchkey app

A static web app (Vite, React, TypeScript, viem). No server holds keys: the wallet signs everything.

    pnpm install
    pnpm gen-abi   # after compiling ../contracts
    pnpm test      # look-alike address check
    pnpm dev

Flow: connect a wallet, create a vault (you are the owner, a second wallet is the guardian), send,
approve with a limit, watch the waiting list, freeze. Share the link with the guardian so they can
open it in their phone wallet's browser.

End-to-end test (real Chrome, fake wallet, local test node): start `npx hardhat node` in `../contracts`
and `npx vite preview --port 4173` here, then `node e2e/smoke.mjs`.

The "Verify this decision" check and the address X-ray have their own test: after `npx hardhat compile`
and with the same node and preview running, `node e2e/verify.mjs` (add `SHOTS=1` for screenshots).
Both tests take `RPC=http://127.0.0.1:8547 APP=http://127.0.0.1:4175/app/` to use other ports.

The fake wallet in `smoke.mjs` and `capture.mjs` switches between the owner and the guardian the way a real wallet
does, with an `accountsChanged` event (`window.__switchAccount(address)`), so the page never reloads for it and
the demo clips have no white flash.

Motion: sheets, toasts and blocks that come and go fade and grow instead of popping (`Modal`, `Reveal`,
`AutoHeight` in `src/ui/components.tsx`, timings in `src/ui/tokens.css`), and all of it is instant when the
system asks for reduced motion. A refresh keeps the vault on screen while it reads (no skeletons after the first
load), and countdowns tick on their own (`src/clock.ts`) instead of redrawing the whole app every second.
