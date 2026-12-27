// Mashgin connection + aggregation of sales by day and product.
// Mashgin Graph API docs: https://graph.mashgin.com/docs
//  - Auth: HTTP Basic with the token as the username and an empty password
//  - /v1/transactions: max range of 1 day per call, pagination with page/has_more, limit <= 1000
//  - Rate limit: 5 requests/second

import { mockDay } from './mock.js';

const BASE = 'https://graph.mashgin.com/v1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function config() {
  return {
    token: process.env.MASHGIN_TOKEN || '',
    groupId: (process.env.MASHGIN_GROUP_ID || '').trim(),
    locationId: (process.env.MASHGIN_LOCATION_ID || '').trim(),
    tz: process.env.TIMEZONE || 'America/Los_Angeles',
    mock: process.env.MASHGIN_MOCK === '1',
  };
}

// ---------- HTTP with rate limiting ----------
let nextSlot = 0;
async function throttle() {
  const now = Date.now();
  const wait = Math.max(0, nextSlot - now);
  nextSlot = Math.max(now, nextSlot) + 230; // ~4.3 req/s, below the 5/s limit
  if (wait) await sleep(wait);
}

async function apiGet(path, params, c, retries = 3) {
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params || {})) url.searchParams.set(k, String(v));
  await throttle();
  const res = await fetch(url, {
    headers: { Authorization: 'Basic ' + Buffer.from(c.token + ':').toString('base64') },
  });
  if ((res.status === 429 || res.status >= 500) && retries > 0) {
    await sleep(1200);
    return apiGet(path, params, c, retries - 1);
  }
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Mashgin ${res.status} at ${path}: ${text.slice(0, 300)}`);
  }
  return res.json();
}

// Resolves MASHGIN_LOCATION_ID (numeric "3905" or "lid_...") to the API id + name
let locCache = null;
async function resolveLocation(c) {
  if (!c.locationId) return null;
  if (!locCache) {
    const r = await apiGet('/locations', {}, c);
    locCache = r.data || [];
  }
  const hit = locCache.find(
    (l) => l.id === c.locationId || String(l.numeric_id) === c.locationId || l.id === `lid_${c.locationId}`
  );
  if (!hit) throw new Error(`Location ${c.locationId} was not found in your Mashgin account.`);
  return { id: hit.id, name: hit.name };
}

// All transactions for ONE UTC day (the API only allows 1 day per call)
async function fetchUtcDay(day, c, loc) {
  if (c.mock) return mockDay(day);
  const path = loc ? `/locations/${loc.id}/transactions` : '/transactions';
  const out = [];
  for (let page = 0; page < 50; page++) {
    const params = {
      start: `${day}T00:00:00Z`,
      end: `${day}T23:59:59Z`,
      page,
      limit: 1000,
      decoded_ids: 'true',
    };
    if (!loc && c.groupId) params.group = c.groupId; // same as your original script
    const r = await apiGet(path, params, c);
    out.push(...(r.data || []));
    if (!r.has_more) break;
  }
  return loc ? out.filter((t) => !t.location_id || t.location_id === loc.id) : out;
}

// ---------- dates ----------
const addDays = (d, n) => {
  const x = new Date(d + 'T00:00:00Z');
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
export function daysBetween(a, b) {
  const out = [];
  for (let d = a; d <= b; d = addDays(d, 1)) out.push(d);
  return out;
}
function localDate(iso, tz) {
  if (!iso) return null;
  const s = /[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : iso + 'Z';
  const dt = new Date(s);
  if (isNaN(dt)) return null;
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(dt);
}
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (v) => Math.round(v * 100) / 100;

// ---------- main ----------
// start/end are LOCAL dates (YYYY-MM-DD). We download UTC days [start-1, end+1]
// and keep only the transactions whose local date falls in range.
// That way the evening sales in LA (which are already "tomorrow" in UTC) land on the right day.
export async function getSales(start, end) {
  const c = config();
  if (!c.mock && !c.token) throw new Error('MASHGIN_TOKEN is missing from the environment variables.');
  if (!c.mock && !c.groupId && !c.locationId) throw new Error('Set MASHGIN_GROUP_ID or MASHGIN_LOCATION_ID.');

  const loc = c.mock ? null : await resolveLocation(c);
  const utcDays = daysBetween(addDays(start, -1), addDays(end, 1));
  const perDay = await Promise.all(utcDays.map((d) => fetchUtcDay(d, c, loc)));

  const seen = new Set();
  const days = {};
  const rows = new Map(); // "date|product" -> row
  const tags = {};

  for (const tx of perDay.flat()) {
    if (tx.status !== 'complete' && tx.status !== 'refunded') continue;
    // A refunded sale arrives twice with the same id: the original ("complete") and a
    // "refunded" copy, where returned items have a negative count and the money returned
    // is a negative tender. The first adds the sale; the second subtracts only the refund.
    const seenKey = tx.id + '|' + tx.status;
    if (seen.has(seenKey)) continue;
    seen.add(seenKey);

    const isRefund = tx.status === 'refunded';
    const tenders = tx.tenders || [];
    const refundTenders = tenders.filter((t) => num(t.payment_amount) < 0);
    // Sales count on the day they were paid; refunds on the day the money was returned
    const when = ((isRefund && refundTenders[0]) || tenders[0] || {}).payment_time || tx.start;
    const d = localDate(when, c.tz);
    if (!d || d < start || d > end) continue;

    const sign = isRefund ? -1 : 1;
    const items = (tx.items || []).filter((it) => !isRefund || num(it.count) < 0);
    const day = (days[d] ||= { tx: 0, refunds: 0, total: 0, tax: 0 });
    if (sign > 0) day.tx += 1;
    else day.refunds += 1;
    if (isRefund) {
      day.total += refundTenders.reduce((a, t) => a + num(t.payment_amount), 0);
      day.tax -= items.reduce((a, it) => a + num(it.tax), 0);
    } else {
      day.total += num(tx.total);
      day.tax += num(tx.tax);
    }

    for (const it of items) {
      const name = String(it.name || 'Unnamed').trim();
      const qty = Math.abs(num(it.count)) || 1;
      const disc = num(it.discount_total);
      // total_price already has the discount applied
      const net = it.total_price != null ? num(it.total_price) : num(it.item_price) * qty - disc;
      const key = d + '|' + name;
      const row = rows.get(key) || { d, p: name, q: 0, g: 0, x: 0, n: 0 };
      row.q += sign * qty;
      row.g += sign * (net + disc);
      row.x += sign * disc;
      row.n += sign * net;
      rows.set(key, row);
      if (it.tags && it.tags.length) (tags[name] ||= new Set()) && it.tags.forEach((t) => tags[name].add(t));
    }
  }

  for (const d of Object.keys(days)) {
    days[d].total = r2(days[d].total);
    days[d].tax = r2(days[d].tax);
  }
  return {
    start,
    end,
    tz: c.tz,
    mock: c.mock,
    scope: loc ? `Location: ${loc.name}` : c.mock ? 'Test data' : `Group ${c.groupId}`,
    generatedAt: new Date().toISOString(),
    days,
    rows: [...rows.values()].map((r) => ({ ...r, q: r2(r.q), g: r2(r.g), x: r2(r.x), n: r2(r.n) })),
    tags: Object.fromEntries(Object.entries(tags).map(([k, v]) => [k, [...v]])),
  };
}

// One raw transaction (card numbers masked) to check the fields
export async function getSample(day) {
  const c = config();
  const loc = c.mock ? null : await resolveLocation(c);
  const txs = await fetchUtcDay(day, c, loc);
  const tx = txs.find((t) => t.items && t.items.length) || txs[0] || null;
  if (tx && tx.tenders) {
    tx.tenders = tx.tenders.map((t) => ({ ...t, card_number: t.card_number ? '****' : t.card_number, request_id: t.request_id ? '***' : t.request_id }));
  }
  return { day, count: txs.length, sample: tx };
}
