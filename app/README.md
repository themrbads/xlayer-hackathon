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
