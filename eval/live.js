// Runs inside the Sprite. Speaks each made-up line with a computer voice, transcribes it, asks the
// model, and checks it, exactly as a voice note would be. Nothing is written to the real book.
import { openBook } from '../src/db.js';
import { check } from '../src/check.js';
import { speak, transcribe, propose } from '../src/gateway.js';

const CHAT = 1, book = openBook(':memory:');
book.trader(CHAT, 'Iya Bisi');
book.record(CHAT, 'seed', 'seed', [
  { type: 'stock_count', item: 'rice', unit: 'bag', qtyMilli: 12000 },
  { type: 'debt', customer: 'Mama Tobi', amountKobo: 500000 }, { type: 'debt', customer: 'Mr Femi', amountKobo: 1000000 }]);
const e = (type, item, qty, naira, customer = null) => [type, item, qty, naira, customer].join('|');
const CASES = [
  ['Sold three bags of rice, two thousand five hundred each. Mama Tobi took two on credit.', [e('sale_cash', 'rice', 1, 2500), e('sale_credit', 'rice', 2, 5000, 'Mama Tobi')]],
  ['Mama Tobi don pay two thousand naira.', [e('payment', '', '', 2000, 'Mama Tobi')]],
  ['I sold five kegs of palm oil for forty thousand naira.', [e('sale_cash', 'palm oil', 5, 40000)]],
  ['I have ten bags of beans left.', [e('stock_count', 'beans', 10, 0)]],
  ['I spent one thousand five hundred on transport.', [e('expense', 'transport', '', 1500)]],
  ['Mr Femi took four paints of garri on credit, one thousand two hundred each.', [e('sale_credit', 'garri', 4, 4800, 'Mr Femi')]],
  ['Sold six crates of eggs.', 'missing'],
  ['How much is Mr Femi owing me?', 'question'],
];
const run = async ([line, want]) => {
  const t = Date.now();
  try {
    const { text, confidence } = await transcribe(await speak(line), ['rice', 'Mama Tobi', 'Mr Femi']);
    const plan = await propose(text);
    const c = check(plan.entries, text, book, CHAT);
    const got = plan.intent === 'question' ? 'question' : c.missing.length ? 'missing' : c.entries.map((r) => e(r.type, r.item ?? '', r.qtyMilli ? r.qtyMilli / 1000 : '', (r.amountKobo ?? 0) / 100, r.customer));
    const right = JSON.stringify([got].flat().sort()) === JSON.stringify([want].flat().sort());
    const asks = Array.isArray(got) && (c.doubts.length || c.similar.length);
    const result = right ? (asks ? 'RIGHT, asks first' : 'RIGHT') : asks || got === 'missing' ? 'WRONG, but asks first' : 'WRONG';
    return { result, ms: Date.now() - t, confidence: +confidence.toFixed(2), heard: text, got: String(got), doubts: c.doubts.join('; '), model: plan.model };
  } catch (err) { return { result: 'FAILED', line, error: err.message }; }
};
const only = Number(process.argv[2] ?? CASES.length); // free models allow few calls a day
CASES.length = Math.min(CASES.length, only);
const results = [], queue = [...CASES];
await Promise.all([1, 2, 3].map(async () => { while (queue.length) results.push(await run(queue.shift())); }));
for (const r of results) console.log(JSON.stringify(r));
console.log(`${results.filter((r) => r.result.startsWith('RIGHT')).length} of ${CASES.length} right; ${results.filter((r) => r.result === 'WRONG').length} wrong and unnoticed`);
