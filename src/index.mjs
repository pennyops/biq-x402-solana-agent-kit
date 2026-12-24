// Solana Agent Kit v2 plugin: Blockchain IQ market data paid per call over x402 (USDC).
// Usage: new SolanaAgentKit(wallet, rpc, { BIQ_PRIVATE_KEY }).use(BiqPlugin)
import { z } from "zod";
import { createBiqClient, loadPrivateKey, BiqError } from "./client.mjs";
import { verdict } from "./verdict.mjs";

const clients = new WeakMap();

function clientFor(agent) {
  let c = clients.get(agent);
  if (!c) {
    const env = { BIQ_PRIVATE_KEY: agent?.config?.BIQ_PRIVATE_KEY ?? process.env.BIQ_PRIVATE_KEY };
    const maxUsdcPerCall = Number(agent?.config?.BIQ_MAX_USDC_PER_CALL ?? 0.05);
    const maxUsdcTotal = Number(agent?.config?.BIQ_MAX_USDC_TOTAL ?? 1.0);
    const allowPayTo = String(agent?.config?.BIQ_ALLOW_PAY_TO ?? "").split(",").map((a) => a.trim()).filter(Boolean);
    c = createBiqClient({ privateKey: loadPrivateKey(env), maxUsdcPerCall, maxUsdcTotal, allowPayTo, fetchImpl: agent?.config?.BIQ_FETCH });
    clients.set(agent, c);
  }
  return c;
}

const fail = (e) => ({ status: "error", ok: false, code: e instanceof BiqError ? e.code : "UNKNOWN", message: String(e?.message ?? e) });
const unwrap = (r) => r.data?.data ?? r.data;

export async function biqMarketBrief(agent) {
  try { const r = await clientFor(agent).brief(); return { status: "success", ok: true, data: unwrap(r), paidTx: r.payment?.transaction ?? null }; } catch (e) { return fail(e); }
}
export async function biqEventCalendar(agent) {
  try { const r = await clientFor(agent).calendar(); return { status: "success", ok: true, data: unwrap(r), paidTx: r.payment?.transaction ?? null }; } catch (e) { return fail(e); }
}
export async function biqMacro(agent) {
  try { const r = await clientFor(agent).macro(); return { status: "success", ok: true, data: unwrap(r), paidTx: r.payment?.transaction ?? null }; } catch (e) { return fail(e); }
}
export async function biqPreTradeCheck(agent, asset = "sol", horizonHours = 24) {
  try {
    const c = clientFor(agent);
    const b = await c.brief();
    const paidTx = [b.payment?.transaction ?? null];
    let calendar = null;
    if (horizonHours > 48) { const cal = await c.calendar(); calendar = unwrap(cal); paidTx.push(cal.payment?.transaction ?? null); }
    return { status: "success", ok: true, ...verdict({ brief: unwrap(b), calendar, asset, horizonHours }), paidTx };
  } catch (e) { return fail(e); }
}

const noInput = z.object({});
export const actions = [
  {
    name: "BIQ_MARKET_BRIEF",
    similes: ["crypto market brief", "what is the market doing", "btc eth sol xrp prices", "market overview"],
    description: "Live crypto market brief from Blockchain IQ ($0.01 USDC via x402): BTC, ETH, SOL, XRP prices with 24h/7d/30d moves, high-importance events in the next 48h, and risk flags.",
    examples: [[{ input: {}, output: { status: "success", data: { asOf: "2026-12-23T14:02:21Z", coins: [{ symbol: "sol", price: 120.5, change24h: 2.1 }], events: [], flags: [] }, paidTx: "0x..." }, explanation: "Get the current market snapshot" }]],
    schema: noInput,
    handler: async (agent) => biqMarketBrief(agent),
  },
  {
    name: "BIQ_EVENT_CALENDAR",
    similes: ["economic calendar", "upcoming market events", "when is fomc", "token unlocks"],
    description: "Market-moving events for the next 90 days from Blockchain IQ ($0.03 USDC via x402): rate decisions, US data releases, token unlocks, regulatory deadlines, network upgrades, each with importance 1-3 and source.",
    examples: [[{ input: {}, output: { status: "success", data: [{ date: "2027-01-27", time: "14:00", title: "FOMC rate decision", importance: 3 }] }, explanation: "List upcoming events" }]],
    schema: noInput,
    handler: async (agent) => biqEventCalendar(agent),
  },
  {
    name: "BIQ_MACRO",
    similes: ["macro indicators", "us inflation", "interest rates", "gdp growth", "gold price"],
    description: "US macro indicators from Blockchain IQ ($0.05 USDC via x402): growth, inflation, labor, rates, oil, gold and silver, each with its reference period and prior reading.",
    examples: [[{ input: {}, output: { status: "success", data: [{ label: "Real GDP growth", value: 4.3, unit: "% ann. (q/q)", asOf: "2026-07-01", priorValue: 2.2 }] }, explanation: "Get the macro backdrop" }]],
    schema: noInput,
    handler: async (agent) => biqMacro(agent),
  },
  {
    name: "BIQ_PRE_TRADE_CHECK",
    similes: ["should I trade now", "is it safe to swap", "pre-trade check", "check before buying", "event risk before trade"],
    description: "Guard rail to run BEFORE a swap or trade of BTC, ETH, SOL or XRP ($0.01, or $0.04 for horizons over 48h). Returns verdict CLEAR, REDUCE SIZE or WAIT with reasons: high-importance events within 12h or inside the holding horizon, 24h moves of 8%+, risk flags. On WAIT, ask the user to confirm before trading.",
    examples: [[{ input: { asset: "sol", horizonHours: 24 }, output: { status: "success", verdict: "WAIT", reasons: ["high-importance event within 12h or just released: US CPI (2027-01-13 08:30 ET, in 3h)"] }, explanation: "Check conditions before swapping SOL" }]],
    schema: z.object({ asset: z.enum(["btc", "eth", "sol", "xrp"]).default("sol"), horizonHours: z.number().min(1).max(2160).default(24) }),
    handler: async (agent, input) => biqPreTradeCheck(agent, input.asset ?? "sol", input.horizonHours ?? 24),
  },
];

const BiqPlugin = {
  name: "biq",
  methods: { biqMarketBrief, biqEventCalendar, biqMacro, biqPreTradeCheck },
  actions,
  initialize(agent) {
    // Fail fast with a clear message if the key is missing or malformed; payments happen per call.
    try { clientFor(agent); } catch (e) { if (!(e instanceof BiqError)) throw e; }
  },
};
export default BiqPlugin;
