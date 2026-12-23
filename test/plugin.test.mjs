import { test } from "node:test";
import assert from "node:assert/strict";
import BiqPlugin, { biqPreTradeCheck, biqMarketBrief } from "../src/index.mjs";

const KEY = "11".repeat(32);
const brief = { data: { asOf: "t", flags: [], coins: [{ symbol: "sol", price: 120, change24h: 9.5 }], events: [] } };
const fakeFetch = (paths) => async (req) => { const url = typeof req === "string" ? req : req.url; paths.push(url); return new Response(JSON.stringify(url.endsWith("/calendar") ? { data: [] } : brief)); };

test("plugin shape matches the Solana Agent Kit Plugin interface", () => {
  assert.equal(BiqPlugin.name, "biq");
  assert.equal(typeof BiqPlugin.initialize, "function");
  assert.deepEqual(Object.keys(BiqPlugin.methods).sort(), ["biqEventCalendar", "biqMacro", "biqMarketBrief", "biqPreTradeCheck"]);
  for (const a of BiqPlugin.actions) {
    assert.match(a.name, /^BIQ_/);
    assert.ok(a.similes.length && a.description.length > 40 && a.examples[0][0].explanation);
    assert.equal(typeof a.schema.safeParse, "function");
    assert.equal(typeof a.handler, "function");
  }
});

test("no key -> NO_KEY result, nothing thrown", async () => {
  const r = await biqMarketBrief({ config: {} });
  assert.deepEqual([r.status, r.code], ["error", "NO_KEY"]);
});

test("pre-trade check: big 24h move -> REDUCE SIZE, calendar only for long horizons", async () => {
  const paths = [];
  const agent = { config: { BIQ_PRIVATE_KEY: KEY, BIQ_FETCH: fakeFetch(paths) } };
  // fetch wrapper only pays on 402; our fake returns 200, so no signing happens
  const r = await biqPreTradeCheck(agent, "sol", 24);
  assert.equal(r.verdict, "REDUCE SIZE");
  assert.equal(paths.filter((p) => p.endsWith("/calendar")).length, 0);
  await biqPreTradeCheck(agent, "sol", 72);
  assert.equal(paths.filter((p) => p.endsWith("/calendar")).length, 1);
});

test("action schema validates input", () => {
  const a = BiqPlugin.actions.find((x) => x.name === "BIQ_PRE_TRADE_CHECK");
  assert.equal(a.schema.safeParse({ asset: "doge" }).success, false);
  assert.deepEqual(a.schema.parse({}), { asset: "sol", horizonHours: 24 });
});

test("registers on a real SolanaAgentKit and exposes Vercel AI tools", async () => {
  const { SolanaAgentKit, KeypairWallet, createVercelAITools } = await import("solana-agent-kit");
  const { Keypair } = await import("@solana/web3.js");
  const agent = new SolanaAgentKit(new KeypairWallet(Keypair.generate(), "http://127.0.0.1:1"), "http://127.0.0.1:1", { BIQ_PRIVATE_KEY: KEY }).use(BiqPlugin);
  assert.ok(agent.actions.some((a) => a.name === "BIQ_PRE_TRADE_CHECK"));
  assert.equal(typeof agent.methods.biqMarketBrief, "function");
  const tools = createVercelAITools(agent, agent.actions);
  assert.ok(Object.keys(tools).length >= 4);
});
