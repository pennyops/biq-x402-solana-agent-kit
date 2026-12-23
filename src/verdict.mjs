// Pure, offline decision logic for biq-pre-trade-check. No network, no payment.
// verdict({ brief, calendar, asset, horizonHours, now }) -> { verdict, reasons[], events[], asset, price, asOf }

const ET = "America/New_York";

// Convert an Eastern wall-clock date/time ("2026-12-23", "08:30") to a UTC Date.
export function etToUtc(date, time) {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = (time && /^\d{1,2}:\d{2}$/.test(time) ? time : "00:00").split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: ET, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .formatToParts(new Date(guess)).filter((p) => p.type !== "literal").map((p) => [p.type, Number(p.value)]));
  const asIfUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
  return new Date(guess + (guess - asIfUtc));
}

export const THRESHOLDS = { nearHours: 12, bigMove24h: 8 };

export function verdict({ brief, calendar = null, asset = "btc", horizonHours = 24, now = new Date() }) {
  const sym = String(asset).toLowerCase();
  const coin = (brief?.coins || []).find((c) => c.symbol === sym);
  if (!coin) throw new Error(`asset ${asset} not in brief (have: ${(brief?.coins || []).map((c) => c.symbol).join(", ")})`);
  const source = horizonHours > 48 && Array.isArray(calendar) ? calendar : brief.events || [];
  const end = now.getTime() + horizonHours * 3600e3;
  const events = source
    .map((e) => ({ ...e, at: etToUtc(e.date, e.time) }))
    .filter((e) => e.importance >= 3 && e.at.getTime() >= now.getTime() - 3600e3 && e.at.getTime() <= end)
    .sort((a, b) => a.at - b.at)
    .map((e) => ({ date: e.date, time: e.time || "", title: e.title, importance: e.importance, hoursAway: Math.round(((e.at - now) / 3600e3) * 10) / 10 }));
  const reasons = [];
  const near = events.filter((e) => e.hoursAway <= THRESHOLDS.nearHours);
  const move = Math.abs(coin.change24h ?? 0);
  if (near.length) reasons.push(`high-importance event within ${THRESHOLDS.nearHours}h or just released: ${near.map((e) => `${e.title} (${e.date} ${e.time} ET, ${e.hoursAway < 0 ? `released ${-e.hoursAway}h ago` : `in ${e.hoursAway}h`})`).join("; ")}`);
  const later = events.filter((e) => e.hoursAway > THRESHOLDS.nearHours);
  if (later.length) reasons.push(`${later.length} ${near.length ? "more " : ""}high-importance event(s) inside the ${horizonHours}h horizon: ${later.map((e) => `${e.title} (${e.date} ${e.time} ET, in ${e.hoursAway}h)`).join("; ")}`);
  if (move >= THRESHOLDS.bigMove24h) reasons.push(`${sym.toUpperCase()} moved ${coin.change24h.toFixed(1)}% in 24h (>= ${THRESHOLDS.bigMove24h}%)`);
  for (const f of brief.flags || []) reasons.push(`risk flag: ${typeof f === "string" ? f : JSON.stringify(f)}`);
  let v = "CLEAR";
  if (near.length) v = "WAIT";
  else if (events.length || move >= THRESHOLDS.bigMove24h) v = "REDUCE SIZE";
  if (!reasons.length) reasons.push(`no high-importance events in ${horizonHours}h and a ${move.toFixed(1)}% 24h move`);
  return { verdict: v, asset: sym, price: coin.price, change24h: coin.change24h, asOf: brief.asOf, horizonHours, events, reasons };
}
