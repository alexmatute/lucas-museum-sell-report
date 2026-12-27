// Simulated data in Mashgin's format (only used when MASHGIN_MOCK=1).
// Lets you test the dashboard without a token. It's not real data.

const PRODUCTS = [
  ['Margherita Pizza', 14.5, ['pizza'], 9],
  ['Pepperoni Pizza', 15.5, ['pizza'], 8],
  ['Classic Burger', 16, ['the-grill'], 10],
  ['Veggie Burger', 15, ['the-grill'], 4],
  ['Carnitas Taco Plate', 13.5, ['tacos'], 7],
  ['Fish Taco Plate', 14.5, ['tacos'], 5],
  ['Caesar Salad', 12, ['salad-bar'], 6],
  ['Build Your Own Salad', 13, ['salad-bar'], 6],
  ['Cold Brew', 5.5, ['beverage'], 9],
  ['Latte', 6, ['beverage'], 8],
  ['Bottled Water', 3.5, ['beverage'], 12],
  ['Chocolate Chip Cookie', 4, ['dessert'], 7],
  ['Kettle Chips', 3, ['snack'], 6],
];

function rng(seed) {
  let s = 0;
  for (const ch of seed) s = (s * 31 + ch.charCodeAt(0)) >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

export function mockDay(utcDay) {
  const rand = rng(utcDay);
  const dow = new Date(utcDay + 'T00:00:00Z').getUTCDay();
  const base = dow === 0 || dow === 6 ? 140 : 95;
  const n = Math.round(base * (0.8 + rand() * 0.4));
  const totalW = PRODUCTS.reduce((a, p) => a + p[3], 0);
  const pick = () => {
    let r = rand() * totalW;
    for (const p of PRODUCTS) if ((r -= p[3]) <= 0) return p;
    return PRODUCTS[0];
  };
  const txs = [];
  for (let i = 0; i < n; i++) {
    // Café hours 10am-6pm Pacific = 18:00-02:00 UTC (some fall on the previous UTC day)
    const hour = (17 + Math.floor(rand() * 9)) % 24;
    const t = `${utcDay}T${String(hour).padStart(2, '0')}:${String(Math.floor(rand() * 60)).padStart(2, '0')}:00Z`;
    const items = [];
    const k = 1 + Math.floor(rand() * 3);
    for (let j = 0; j < k; j++) {
      const [name, price, tags] = pick();
      const count = rand() < 0.15 ? 2 : 1;
      const total = price * count;
      const disc = rand() < 0.08 ? Math.round(total * 0.2 * 100) / 100 : 0;
      const tax = Math.round((total - disc) * 0.095 * 100) / 100;
      items.push({ name, count, item_price: price, total_price: total - disc, discount_total: disc, tax, tags, taxes: [{ name: 'LA Sales Tax', amount: tax }] });
    }
    const sub = items.reduce((a, it) => a + it.total_price + it.discount_total, 0);
    const disc = items.reduce((a, it) => a + it.discount_total, 0);
    const tax = items.reduce((a, it) => a + it.tax, 0);
    const sale = {
      id: `tx_mock_${utcDay}_${i}`,
      start: t,
      status: 'complete',
      sub_total: sub,
      discount_total: disc,
      tax,
      total: Math.round((sub - disc + tax) * 100) / 100,
      items,
      tenders: [{ payment_time: t, payment_method: 'credit_card', card_type: 'Visa', payment_amount: sub - disc + tax }],
    };
    txs.push(sale);
    // Like Mashgin: a refund is a second copy with the same id
    if (rand() < 0.015) {
      txs.push({
        ...sale,
        status: 'refunded',
        items: items.map((it) => ({ ...it, count: -it.count })),
        tenders: [...sale.tenders, { ...sale.tenders[0], payment_amount: -sale.tenders[0].payment_amount }],
      });
    }
  }
  return txs;
}
