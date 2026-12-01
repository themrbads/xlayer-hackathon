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
