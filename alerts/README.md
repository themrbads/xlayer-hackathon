# Latchkey alerts

Watches one vault and sends Telegram messages to the owner and the guardian when an action is queued,
a new address is saved, the vault is frozen or unfrozen, or a key is changed.

Run it (Node 22):

    pnpm install
    pnpm test
    RPC_URL=... VAULT=0x... APP_URL=https://... CHAIN_ID=1952 \
    TELEGRAM_BOT_TOKEN=... TELEGRAM_CHAT_IDS=111,222 pnpm start

The bot token and chat ids are settings you pass in the environment. Never commit them.
`src/core.ts` uses only `fetch`, so the same code can later run as a scheduled Cloudflare Worker.
Status: tested with a fake chain and a fake Telegram. Not yet run against a real bot.
