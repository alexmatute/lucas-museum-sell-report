// GET /api/sample?day=YYYY-MM-DD  -> one raw Mashgin transaction (cards masked)
// Useful for confirming the field names (name, count, total_price, discount_total).
import { getSample } from '../lib/mashgin.js';
import { checkKey } from '../lib/auth.js';

export default async function handler(req, res) {
  if (!checkKey(req, res)) return;
  const day = (req.query && req.query.day) || new Date().toISOString().slice(0, 10);
  try {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(await getSample(day));
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
}
