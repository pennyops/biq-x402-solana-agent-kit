// Free dry run: no wallet, no payment. Checks that each paid endpoint answers 402 with a
// Base-USDC quote under the skill's cap, then shows a pre-trade verdict on example data.
import { makeSelector, BIQ_BASE } from "./src/client.mjs";
import { verdict } from "./src/verdict.mjs";
import { actions } from "./src/index.mjs";

console.log(`Plugin actions registered: ${actions.map((a) => a.name).join(", ")}\n`);

const CAPS = { brief: 0.05, calendar: 0.05, macro: 0.05 }; // the plugin's default maxUsdcPerCall
let ok = true;
for (const [path, cap] of Object.entries(CAPS)) {
  try {
    const res = await fetch(`${BIQ_BASE}/${path}`, { headers: { accept: "application/json" } });
    const hdr = res.headers.get("payment-required");
    if (res.status !== 402 || !hdr) throw new Error(`expected 402 with PAYMENT-REQUIRED, got ${res.status}`);
    const req = JSON.parse(Buffer.from(hdr, "base64").toString());
    const pick = makeSelector(Math.round(cap * 1e6))(req.x402Version, req.accepts);
    console.log(`/${path}: 402, quote $${Number(pick.amount) / 1e6} USDC on Base to ${pick.payTo} (cap $${cap}) -> would pay`);
  } catch (e) {
    ok = false;
    console.log(`/${path}: FAIL ${e.code || ""} ${e.message}`);
  }
}

const now = new Date();
const inHours = (h) => { const d = new Date(now.getTime() + h * 3600e3); const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(d).map((x) => [x.type, x.value])); return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` }; };
const example = { asOf: now.toISOString(), flags: [], coins: [{ symbol: "sol", price: 120.5, change24h: 2.1 }],
  events: [{ ...inHours(30), title: "FOMC rate decision (example)", importance: 3 }] };
console.log("\nExample BIQ_PRE_TRADE_CHECK verdict (offline data, sol, 48h):");
console.log(JSON.stringify(verdict({ brief: example, asset: "sol", horizonHours: 48, now }), null, 2));
process.exit(ok ? 0 : 1);
