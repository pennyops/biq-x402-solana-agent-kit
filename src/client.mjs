// Blockchain IQ x402 client: pays per call in USDC on Base, with a spend cap and clear errors.
import { wrapFetchWithPaymentFromConfig, decodePaymentResponseHeader } from "@x402/fetch";
import { ExactEvmScheme } from "@x402/evm";
import { privateKeyToAccount } from "viem/accounts";

export const BIQ_BASE = "https://www.blockchainiq.co/api/x402/v1";
const BASE_USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";

export class BiqError extends Error {
  constructor(message, { status, code, body } = {}) {
    super(message);
    this.name = "BiqError";
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

// Picks the Base USDC option and refuses anything above maxAtomic (USDC has 6 decimals).
// Optional budget: { remaining() -> atomic USDC left this session, onQuote(amount) } refuses a quote
// that would push the session total past maxUsdcTotal (OVER_BUDGET), so a looping agent can't drain the wallet.
// Optional allowPayTo: seller payout wallets this client may pay; any other payTo is refused (PAYTO_NOT_ALLOWED).
export function makeSelector(maxAtomic, budget = null, allowPayTo = []) {
  const allow = (allowPayTo || []).map((a) => String(a).toLowerCase()).filter(Boolean);
  return (_version, accepts) => {
    const opt = (accepts || []).find(
      (a) => a.network === "eip155:8453" && String(a.asset).toLowerCase() === BASE_USDC
    );
    if (!opt) throw new BiqError("no Base USDC payment option offered", { code: "NO_BASE_USDC" });
    if (allow.length && !allow.includes(String(opt.payTo).toLowerCase())) {
      throw new BiqError(`seller ${opt.payTo} is not on the allowPayTo list`, { code: "PAYTO_NOT_ALLOWED" });
    }
    if (BigInt(opt.amount) > BigInt(maxAtomic)) {
      throw new BiqError(`price ${opt.amount} exceeds cap ${maxAtomic} (atomic USDC)`, { code: "OVER_CAP" });
    }
    if (budget) {
      const left = BigInt(budget.remaining());
      if (BigInt(opt.amount) > left) {
        throw new BiqError(`price ${opt.amount} exceeds the session budget left ${left} (atomic USDC)`, { code: "OVER_BUDGET" });
      }
      budget.onQuote?.(opt.amount);
    }
    return opt;
  };
}

export function loadPrivateKey(env = process.env) {
  let k = (env.BIQ_PRIVATE_KEY || "").trim();
  if (!k) throw new BiqError("set BIQ_PRIVATE_KEY (a Base wallet holding a little USDC)", { code: "NO_KEY" });
  if (!k.startsWith("0x")) k = "0x" + k;
  if (!/^0x[0-9a-fA-F]{64}$/.test(k)) throw new BiqError("BIQ_PRIVATE_KEY is not a 32-byte hex key", { code: "BAD_KEY" });
  return k;
}

export function createBiqClient({ privateKey, maxUsdcPerCall = 0.05, maxUsdcTotal = 1.0, allowPayTo = [], fetchImpl = globalThis.fetch, base = BIQ_BASE } = {}) {
  const maxAtomic = Math.round(maxUsdcPerCall * 1e6);
  const totalAtomic = BigInt(Math.round(maxUsdcTotal * 1e6));
  let spentAtomic = 0n; // settled payments this session
  let quoted = null; // amount of the quote being paid right now
  let payFetch = null;
  let selectorError = null; // x402 wraps selector errors in a plain Error; keep ours to rethrow with its code
  const select = makeSelector(maxAtomic, {
    remaining: () => (totalAtomic > spentAtomic ? totalAtomic - spentAtomic : 0n),
    onQuote: (amount) => { quoted = amount; },
  }, allowPayTo);
  if (privateKey) {
    const account = privateKeyToAccount(privateKey);
    payFetch = wrapFetchWithPaymentFromConfig(fetchImpl, {
      schemes: [{ network: "eip155:8453", client: new ExactEvmScheme(account) }],
      paymentRequirementsSelector: (v, reqs) => {
        try { return select(v, reqs); } catch (e) { selectorError = e; throw e; }
      },
    });
  }
  const spent = [];

  async function get(path, { paid = true } = {}) {
    const url = base + path;
    const f = paid ? payFetch : fetchImpl;
    if (!f) throw new BiqError("paid call needs a privateKey", { code: "NO_KEY" });
    let res;
    selectorError = null;
    quoted = null;
    try {
      res = await f(url, { headers: { accept: "application/json" } });
    } catch (e) {
      if (e instanceof BiqError) throw e;
      if (selectorError) throw selectorError;
      throw new BiqError(`request failed: ${e.message}`, { code: "NETWORK" });
    }
    const text = await res.text();
    let body;
    try { body = JSON.parse(text); } catch { body = text; }
    if (res.status === 402) throw new BiqError("payment was not accepted (402 after retry)", { status: 402, code: "PAYMENT_REJECTED", body });
    if (res.status === 503) throw new BiqError("resource temporarily unavailable; you were not charged", { status: 503, code: "UNAVAILABLE", body });
    if (!res.ok) throw new BiqError(`HTTP ${res.status}`, { status: res.status, code: "HTTP", body });
    const pr = res.headers.get("payment-response") || res.headers.get("x-payment-response");
    let payment = null;
    if (pr) {
      try { payment = decodePaymentResponseHeader(pr); } catch { payment = { raw: pr }; }
      if (quoted != null) spentAtomic += BigInt(quoted);
      spent.push({ path, tx: payment.transaction, network: payment.network, amount: quoted });
    }
    return { data: body, payment };
  }

  return {
    sample: () => get("/sample", { paid: false }),
    catalog: () => get("", { paid: false }),
    brief: () => get("/brief"),
    macro: () => get("/macro"),
    calendar: () => get("/calendar"),
    receipts: () => spent.slice(),
    spentUsdc: () => Number(spentAtomic) / 1e6,
  };
}
