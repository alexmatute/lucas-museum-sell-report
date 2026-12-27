// Optional protection: if DASHBOARD_PASSWORD is set, every call to /api
// must send the header x-dashboard-key with that value.
import crypto from 'node:crypto';

export function checkKey(req, res) {
  const pass = process.env.DASHBOARD_PASSWORD;
  if (!pass) return true;
  const got = String(req.headers['x-dashboard-key'] || '');
  const a = crypto.createHash('sha256').update(got).digest();
  const b = crypto.createHash('sha256').update(pass).digest();
  if (crypto.timingSafeEqual(a, b)) return true;
  res.status(401).json({ error: 'Incorrect password' });
  return false;
}
