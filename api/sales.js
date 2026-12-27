// GET /api/sales?start=YYYY-MM-DD&end=YYYY-MM-DD
import { getSales, daysBetween } from '../lib/mashgin.js';
import { checkKey } from '../lib/auth.js';

const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');

export default async function handler(req, res) {
  if (!checkKey(req, res)) return;
  const { start, end } = req.query || {};
  if (!isDate(start) || !isDate(end) || start > end) {
    return res.status(400).json({ error: 'Use ?start=YYYY-MM-DD&end=YYYY-MM-DD' });
  }
  if (daysBetween(start, end).length > 62) {
    return res.status(400).json({ error: 'Maximum range: 62 days.' });
  }
  try {
    const data = await getSales(start, end);
    // No CDN caching: it would bypass the dashboard password
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(data);
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
}
