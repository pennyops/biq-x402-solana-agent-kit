// One live paid call ($0.01) through a real SolanaAgentKit agent with the plugin.
// Usage: BIQ_PRIVATE_KEY=0x... node smoke.mjs   (no Solana funds or RPC calls needed)
import { SolanaAgentKit, KeypairWallet } from "solana-agent-kit";
import { Keypair } from "@solana/web3.js";
import BiqPlugin from "./src/index.mjs";

const rpc = process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";
const agent = new SolanaAgentKit(new KeypairWallet(Keypair.generate(), rpc), rpc, { BIQ_PRIVATE_KEY: process.env.BIQ_PRIVATE_KEY }).use(BiqPlugin);
const action = agent.actions.find((a) => a.name === "BIQ_MARKET_BRIEF");
const out = await action.handler(agent, {});
console.log(JSON.stringify(out.ok ? { ok: true, asOf: out.data.asOf, coins: out.data.coins.map((c) => [c.symbol, Math.round(c.price * 100) / 100]), paidTx: out.paidTx } : out));
process.exit(out.ok ? 0 : 1);
