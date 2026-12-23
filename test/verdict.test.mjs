import { test } from "node:test";
import assert from "node:assert/strict";
import { verdict, etToUtc } from "../src/verdict.mjs";

const coins = [{ symbol: "btc", price: 46884, change24h: 3.9 }, { symbol: "eth", price: 1500, change24h: -9.2 }];
const brief = (events = [], flags = []) => ({ asOf: "2026-12-23T14:00:00Z", coins, events, flags });
const now = new Date("2026-12-23T12:00:00Z"); // 07:00 ET

test("etToUtc handles EST and EDT", () => {
  assert.equal(etToUtc("2026-12-23", "08:30").toISOString(), "2026-12-23T13:30:00.000Z");
  assert.equal(etToUtc("2026-07-01", "08:30").toISOString(), "2026-07-01T12:30:00.000Z");
  assert.equal(etToUtc("2026-12-24", "").toISOString(), "2026-12-24T05:00:00.000Z");
});

test("WAIT when a high-importance event is within 12h", () => {
  const r = verdict({ brief: brief([{ date: "2026-12-23", time: "08:30", title: "US GDP", importance: 3 }]), asset: "btc", now });
  assert.equal(r.verdict, "WAIT");
  assert.equal(r.events[0].hoursAway, 1.5);
  assert.match(r.reasons[0], /US GDP/);
});

test("REDUCE SIZE when the event is inside the horizon but not near", () => {
  const r = verdict({ brief: brief([{ date: "2026-12-24", time: "10:00", title: "Jobless claims", importance: 3 }]), asset: "btc", horizonHours: 36, now });
  assert.equal(r.verdict, "REDUCE SIZE");
});

test("events outside the horizon and low importance are ignored -> CLEAR", () => {
  const r = verdict({ brief: brief([{ date: "2026-12-25", time: "10:00", title: "Far", importance: 3 }, { date: "2026-12-23", time: "09:00", title: "Minor", importance: 2 }]), asset: "btc", horizonHours: 24, now });
  assert.equal(r.verdict, "CLEAR");
  assert.deepEqual(r.events, []);
});

test("big 24h move alone -> REDUCE SIZE", () => {
  assert.equal(verdict({ brief: brief(), asset: "eth", now }).verdict, "REDUCE SIZE");
});

test("long horizon uses the calendar and risk flags become reasons", () => {
  const cal = [{ date: "2027-01-27", time: "14:00", title: "FOMC rate decision", importance: 3 }];
  const r = verdict({ brief: brief([], ["thin holiday liquidity"]), calendar: cal, asset: "btc", horizonHours: 24 * 40, now });
  assert.equal(r.verdict, "REDUCE SIZE");
  assert.ok(r.reasons.some((x) => /thin holiday liquidity/.test(x)));
  assert.equal(r.events[0].title, "FOMC rate decision");
});

test("unknown asset throws", () => {
  assert.throws(() => verdict({ brief: brief(), asset: "doge", now }), /not in brief/);
});

