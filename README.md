# biq-x402-solana-agent-kit

[![test](https://github.com/pennyops/biq-x402-solana-agent-kit/actions/workflows/test.yml/badge.svg)](https://github.com/pennyops/biq-x402-solana-agent-kit/actions/workflows/test.yml)

A [Solana Agent Kit](https://github.com/sendaifun/solana-agent-kit) v2 plugin that gives an agent live market data from the [Blockchain IQ x402 API](https://www.blockchainiq.co/api/x402/v1), paid per call in USDC. No API key or account: a wallet pays when the agent uses an action.

| Action | Method | Endpoint | Price |
|---|---|---|---|
| `BIQ_MARKET_BRIEF` | `biqMarketBrief(agent)` | `/brief`: BTC, ETH, SOL, XRP prices, 24h/7d/30d moves, events in the next 48h, risk flags | $0.01 |
| `BIQ_EVENT_CALENDAR` | `biqEventCalendar(agent)` | `/calendar`: ~30 market-moving events over 90 days | $0.03 |
| `BIQ_MACRO` | `biqMacro(agent)` | `/macro`: US growth, inflation, labor, rates, oil, gold, silver | $0.05 |
| `BIQ_PRE_TRADE_CHECK` | `biqPreTradeCheck(agent, asset, horizonHours)` | `/brief` (+ `/calendar` if horizon > 48h): **CLEAR / REDUCE SIZE / WAIT** before a trade | $0.01 / $0.04 |

## Why: a guard rail in front of the swap

Solana Agent Kit agents can trade (Jupiter swaps, perps, lending). `BIQ_PRE_TRADE_CHECK` is meant to run before those actions: it returns **WAIT** if a high-importance event (FOMC, CPI, GDP, ECB/BoJ, large unlock) is within 12 hours or was released in the last hour, **REDUCE SIZE** if one falls inside the holding horizon or the asset moved 8%+ in 24h, and **CLEAR** otherwise, with every reason listed (event, ET time, hours away, risk flags). The rules are a pure, unit-tested function (`src/verdict.mjs`, including EST/EDT conversion), so the model gets a deterministic answer instead of improvising one.

## Use

```bash
npm install github:pennyops/biq-x402-solana-agent-kit solana-agent-kit
```

```js
import { SolanaAgentKit, KeypairWallet, createVercelAITools } from "solana-agent-kit";
import BiqPlugin from "biq-x402-solana-agent-kit";

const agent = new SolanaAgentKit(wallet, RPC_URL, { BIQ_PRIVATE_KEY: process.env.BIQ_PRIVATE_KEY })
  .use(BiqPlugin);                      // alongside TokenPlugin, DefiPlugin, ...

await agent.methods.biqPreTradeCheck(agent, "sol", 72);   // direct call
const tools = createVercelAITools(agent, agent.actions);  // or hand the actions to your LLM
```

Config keys: `BIQ_PRIVATE_KEY` (required; falls back to the env var of the same name), `BIQ_MAX_USDC_PER_CALL` (default 0.05), `BIQ_MAX_USDC_TOTAL` (session budget, default 1.00) and `BIQ_ALLOW_PAY_TO` (optional comma list of seller payout wallets).

## Quick start (clone, test, one paid call)

```bash
git clone https://github.com/pennyops/biq-x402-solana-agent-kit
cd biq-x402-solana-agent-kit
npm install
npm test                                   # offline, no wallet, no payment
npm run demo                               # free: checks each endpoint's live 402 quote against the cap, plus an example verdict
BIQ_PRIVATE_KEY=0xYOUR_KEY npm run smoke   # one real paid call ($0.01) through a real SolanaAgentKit agent
```

`smoke.mjs` builds a `SolanaAgentKit` with a throwaway Solana keypair (no SOL needed, no transactions sent), registers the plugin and runs the `BIQ_MARKET_BRIEF` action handler. It prints the prices and the settlement tx hash.

## Payments

- **Rail:** Blockchain IQ quotes USDC on Base, Solana and Polygon. This plugin pays on **Base** with the official x402 client packages (`@x402/fetch`, `@x402/evm`): an EIP-3009 USDC authorization settled by the facilitator, so the paying wallet needs a little USDC and no ETH. `BIQ_PRIVATE_KEY` is that Base key; use a dedicated hot wallet. The agent's Solana wallet is never used for payment.
- **Spend cap:** the client refuses to sign when a quote exceeds `BIQ_MAX_USDC_PER_CALL` (`OVER_CAP`).
- **Session budget:** a quote that would push the agent's total spend past `BIQ_MAX_USDC_TOTAL` is refused before signing (`OVER_BUDGET`), so a looping agent can't drain the wallet.
- **Seller allowlist (opt-in):** with `BIQ_ALLOW_PAY_TO` set (Blockchain IQ's payout wallet is `0x617dA9383fbA67e86137BC4924b8b7E400fB7C9e`), a quote whose `payTo` is not listed is refused before signing (`PAYTO_NOT_ALLOWED`).
- **Base USDC only:** the payment selector accepts only USDC (`0x8335...2913`) on `eip155:8453`.
- **Receipts:** successful results include `paidTx`, the Base settlement tx hash.
- **No throws into the agent loop:** failures come back as `{ status: "error", code, message }` with `NO_KEY`, `BAD_KEY`, `OVER_CAP`, `OVER_BUDGET`, `PAYTO_NOT_ALLOWED`, `NO_BASE_USDC`, `PAYMENT_REJECTED`, `UNAVAILABLE` (503, not charged), `NETWORK`, `HTTP`.
- **No secrets in the repo:** the key is read from agent config or the environment only.

## Verified live

`BIQ_MARKET_BRIEF` run through a real `SolanaAgentKit` agent on 2026-12-23: paid $0.01, Base tx [0x62aa9d3f...3fa3](https://basescan.org/tx/0x62aa9d3f99cd255e2d25e8e99ded75b9ab1d696fde068cb2e680977337e93fa3).

## Tests

`npm test` runs offline (Node's test runner, mocked fetch): the plugin matches the SAK `Plugin`/`Action` interfaces, it registers on a real `SolanaAgentKit` and converts to Vercel AI tools, the action schemas validate input, a missing key returns `NO_KEY` without throwing, the pre-trade check fetches the calendar only for long horizons, and the verdict rules (WAIT / REDUCE SIZE / CLEAR, horizon filtering, EST/EDT). CI runs them on Node 20 and 22.

Market data and analysis from Blockchain IQ, not investment advice. MIT license.
