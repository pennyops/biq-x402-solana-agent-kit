import { test } from "node:test";
import assert from "node:assert/strict";
import { makeSelector, BiqError } from "../src/client.mjs";

const USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
const opt = (amount) => ({ scheme: "exact", network: "eip155:8453", amount, asset: USDC, payTo: "0x617dA9383fbA67e86137BC4924b8b7E400fB7C9e" });

test("session budget refuses a quote past BIQ_MAX_USDC_TOTAL (OVER_BUDGET) and allows one within it", () => {
  let left = 15000n;
  const sel = makeSelector(50000, { remaining: () => left });
  assert.equal(sel(2, [opt("10000")]).amount, "10000");
  left = 5000n;
  assert.throws(() => sel(2, [opt("10000")]), (e) => e instanceof BiqError && e.code === "OVER_BUDGET");
});
