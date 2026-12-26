// Shows the pages with a made-up trader's book, on this computer only.
import { openBook } from '../src/db.js';
import { createApp } from '../src/server.js';
const clock = { now: Date.now() - 26 * 3600e3 };
const book = openBook(':memory:', () => clock.now);
const t = book.trader(1, 'Iya Bisi');
let n = 0;
const add = (...e) => book.record(1, `d${++n}`, '', e);
add({ type: 'stock_count', item: 'rice', unit: 'bag', qtyMilli: 12000 }, { type: 'stock_count', item: 'garri', unit: 'paint', qtyMilli: 6000 });
add({ type: 'sale_credit', item: 'garri', unit: 'paint', qtyMilli: 4000, unitKobo: 120000, amountKobo: 480000, customer: 'Mr Femi' });
clock.now = Date.now() - 60e3;
add({ type: 'sale_cash', item: 'rice', unit: 'bag', qtyMilli: 1000, unitKobo: 250000, amountKobo: 250000 }, { type: 'sale_credit', item: 'rice', unit: 'bag', qtyMilli: 2000, unitKobo: 250000, amountKobo: 500000, customer: 'Mama Tobi' });
add({ type: 'sale_cash', item: 'palm oil', unit: 'keg', qtyMilli: 5000, unitKobo: 800000, amountKobo: 4000000 });
book.undo(1, 'u1');
add({ type: 'payment', amountKobo: 200000, customer: 'Mama Tobi' });
add({ type: 'expense', item: 'transport', amountKobo: 50000 });
const port = Number(process.env.PORT ?? 8099);
createApp({ book, agent: { handle: async () => {} }, secret: 'demo-only-never-used-anywhere' }).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}/book/${t.page_token}`));
