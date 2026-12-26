import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, rec, sale, CHAT, T0 } from './helpers.js';
import { sendDaily } from '../src/daily.js';
import { parseProposal } from '../src/gateway.js';

const RICE = 'Sold three bags of rice, two thousand five hundred each. Mama Tobi took two on credit.';
const riceSale = () => rec(sale('rice', 'bag', 1, 2500), sale('rice', 'bags', 2, 2500, 'Mama Tobi'));

test('writes a mixed cash and credit sale, with debt and stock', async () => {
  const s = setup({ replies: [rec({ type: 'stock_count', item: 'rice', unit: 'bags', qty: 12 }), riceSale()] });
  await s.text('I have 12 bags of rice left');
  await s.text(RICE);
  assert.match(s.last(), /1 bag × ₦2,500 = ₦2,500, cash/);
  assert.match(s.last(), /2 bags × ₦2,500 = ₦5,000, on credit to Mama Tobi/);
  assert.match(s.last(), /Mama Tobi now owes ₦5,000/);
  assert.match(s.last(), /Rice left: 9 bags/);
  assert.equal(s.lines(), 3);
});

test('a figure the trader never said is not written until they confirm', async () => {
  const s = setup({ replies: [rec(sale('rice', 'bag', 3, 3500))] });
  await s.text('Sold three bags of rice, 2,500 each');
  assert.equal(s.lines(), 0);
  assert.match(s.last(), /Rice at ₦3,500 each/);
  await s.press(1);
  assert.equal(s.lines(), 0);
  assert.match(s.last(), /wrote nothing/);
});

test('confirming writes it once, and the old button is then dead', async () => {
  const s = setup({ replies: [rec(sale('rice', 'bag', 3, 3500))] });
  await s.text('Sold three bags of rice');
  const button = s.sent.at(-1);
  await s.press(0);
  assert.equal(s.lines(), 1);
  s.sent.push(button);
  await s.press(0);
  assert.equal(s.lines(), 1);
  assert.match(s.last(), /old now/);
});

test('“cancel that” drops an open question and leaves the last sale alone', async () => {
  const s = setup({ replies: [riceSale(), rec(sale('rice', 'bag', 3, 3500)), rec(sale('rice', 'bag', 3, 3500))] });
  await s.text(RICE);
  await s.text('Sold three bags of rice');
  await s.text('Cancel that');
  assert.match(s.last(), /wrote nothing/);
  assert.equal(s.book.debtOf(CHAT, 'Mama Tobi'), 500000);
  await s.text('Sold three bags of rice');
  await s.text('yes');
  assert.equal(s.lines(), 3);
});

test('a receipt that fails to send does not claim nothing was written', async () => {
  const s = setup({ replies: [riceSale()] });
  const real = s.io.telegram;
  let first = true;
  s.io.telegram = async (m, b) => { if (first) { first = false; throw new Error('offline'); } return real(m, b); };
  await s.text(RICE);
  assert.equal(s.lines(), 2);
  assert.match(s.last(), /did write that down/);
});

test('invented item and customer are questioned', async () => {
  const s = setup({ replies: [rec(sale('beans', 'bag', 3, 2500, 'Mr Femi'))] });
  await s.text('Sold three bags of rice 2,500 each to Mama Tobi on credit');
  assert.match(s.last(), /item is Beans/);
  assert.match(s.last(), /customer is Mr Femi/);
  assert.equal(s.lines(), 0);
});

test('missing price: asks, then joins the answer to the first words', async () => {
  const s = setup({ replies: [rec(sale('garri', 'paint', 4, null)), rec(sale('garri', 'paint', 4, 1200))] });
  await s.text('Sold four paint of garri');
  assert.match(s.last(), /How much was each paint of Garri/);
  await s.text('1200');
  assert.equal(s.proposed[1], 'Sold four paint of garri. 1200');
  assert.match(s.last(), /4 paints × ₦1,200 = ₦4,800/);
});

test('missing price: uses the last price and says so', async () => {
  const s = setup({ replies: [rec(sale('rice', 'bag', 1, 2500)), rec(sale('rice', 'bag', 2, null))] });
  await s.text('one bag of rice 2500');
  await s.text('two bags of rice');
  assert.match(s.last(), /₦5,000/);
  assert.match(s.last(), /used your last one, ₦2,500/);
});

test('a total price is kept exactly', async () => {
  const s = setup({ replies: [rec({ type: 'sale_cash', item: 'eggs', unit: 'crate', qty: 3, total: 10000 })] });
  await s.text('three crates of eggs for 10,000');
  assert.equal(s.book.totals(CHAT, 0, T0 + 1).cash, 1000000);
});

test('a near-miss name asks before opening a second account', async () => {
  const s = setup({ replies: [riceSale(), rec(sale('rice', 'bag', 1, 2500, 'Mama Toby')), rec(sale('rice', 'bag', 1, 2500, 'Mama Toby'))] });
  await s.text(RICE);
  await s.text('one bag of rice 2500 credit to Mama Toby');
  assert.match(s.last(), /Is that Mama Tobi/);
  await s.press(0);
  assert.deepEqual(s.book.debts(CHAT).map((d) => [d.customer, d.owed]), [['Mama Tobi', 750000]]);
  await s.text('one bag of rice 2500 credit to Mama Toby');
  await s.press(1);
  assert.equal(s.book.debtOf(CHAT, 'Mama Toby'), 250000);
});

test('“Mr. Femi” and “Mr Femi” are one person', async () => {
  const s = setup({ replies: [rec(sale('rice', 'bag', 1, 2500, 'Mr Femi')), rec(sale('rice', 'bag', 1, 2500, 'Mr. Femi'))] });
  await s.text('one bag of rice 2500 credit to Mr Femi');
  await s.text('one bag of rice 2500 credit to Mr. Femi');
  assert.deepEqual(s.book.debts(CHAT).map((d) => [d.customer, d.owed]), [['Mr Femi', 500000]]);
});

test('payments lower the debt; paying more than is owed is questioned', async () => {
  const pay = (n) => rec({ type: 'payment', total: n, customer: 'Mama Tobi' });
  const s = setup({ replies: [riceSale(), pay(2000), pay(9000)] });
  await s.text(RICE);
  await s.text('Mama Tobi don pay two thousand');
  assert.match(s.last(), /now owes ₦3,000/);
  await s.text('Mama Tobi paid 9000');
  assert.match(s.last(), /they owe ₦3,000/);
  assert.equal(s.book.debtOf(CHAT, 'Mama Tobi'), 300000);
});

test('“don pay” misheard as “don’t pay” is asked about, never guessed', async () => {
  const pay = () => rec({ type: 'payment', total: 2000, customer: 'Mama Tobi' });
  const s = setup({ replies: [riceSale(), pay(), pay()] });
  await s.text(RICE);
  await s.text('Mama Tobi, don\'t pay two thousand.');
  assert.match(s.last(), /I heard “don't”, but I understood: Mama Tobi paid ₦2,000/);
  assert.equal(s.book.debtOf(CHAT, 'Mama Tobi'), 500000);
  await s.press(0);
  assert.match(s.last(), /now owes ₦3,000/);
  await s.text('Mama Tobi don pay two thousand');
  assert.match(s.last(), /now owes ₦1,000/);
});

test('undo restores the book, keeps the history, and cannot be done twice', async () => {
  const s = setup({ replies: [riceSale()] });
  await s.text(RICE);
  const receipt = s.sent.at(-1);
  await s.text('undo that');
  assert.match(s.last(), /Undone/);
  assert.equal(s.book.debtOf(CHAT, 'Mama Tobi'), 0);
  assert.equal(s.lines(), 2);
  s.sent.push(receipt);
  await s.press(0);
  assert.match(s.last(), /already undone/);
});

test('the database refuses to change or delete a line', async () => {
  const s = setup({ replies: [riceSale()] });
  await s.text(RICE);
  for (const sql of ['UPDATE entries SET amount_kobo=1', 'DELETE FROM entries', 'DELETE FROM batches', 'UPDATE batches SET words=1'])
    assert.throws(() => s.book.db.exec(sql), /append-only/);
});

test('a repeated Telegram delivery is written once', async () => {
  const s = setup({ replies: [riceSale(), riceSale()] });
  await Promise.all([s.text(RICE, 500), s.text(RICE, 500)]);
  assert.equal(s.lines(), 2);
});

test('when the model fails nothing is written, and the trader is told', async () => {
  const s = setup({ replies: [new Error('busy')] });
  await s.text(RICE);
  assert.equal(s.lines(), 0);
  assert.match(s.last(), /Something went wrong/);
});

test('voice: shows what it heard, and passes known names as key terms', async () => {
  const s = setup({ replies: [riceSale(), riceSale()], heard: [{ text: RICE, confidence: 0.97 }, { text: RICE, confidence: 0.4 }] });
  await s.voice();
  assert.match(s.sent.at(-2).text, /🎤/);
  assert.match(s.last(), /new name: “Mama Tobi”/);
  assert.equal(s.lines(), 0);
  await s.press(0);
  assert.equal(s.lines(), 2);
  await s.voice();
  assert.deepEqual(s.io.terms, ['rice', 'Mama Tobi']);
  assert.match(s.last(), /I heard:/);
  assert.equal(s.lines(), 2);
});

test('a new name heard by voice can be corrected by typing it, once', async () => {
  const words = 'Sold two bags of rice, two thousand five hundred each, to Mamatoby on credit.';
  const s = setup({ replies: [rec(sale('rice', 'bag', 2, 2500, 'Mamatoby')), rec(sale('rice', 'bag', 2, 2500, 'Mama Tobi'))], heard: [{ text: words, confidence: 1 }, { text: words.replace('Mamatoby', 'Mama Tobi'), confidence: 1 }] });
  await s.voice();
  await s.text('mama tobi');
  assert.match(s.last(), /Mama Tobi now owes ₦5,000/);
  assert.equal(s.proposed.length, 1);
  await s.voice();
  assert.match(s.last(), /Mama Tobi now owes ₦10,000/);
});

test('“Mamatobi” joins the account of “Mama Tobi”', async () => {
  const s = setup({ replies: [riceSale(), rec({ type: 'payment', total: 1000, customer: 'Mamatobi' })] });
  await s.text(RICE);
  await s.text('Mamatobi paid 1000');
  assert.match(s.last(), /Mama Tobi now owes ₦4,000/);
});

test('a dollar sign misheard for “two” is questioned', async () => {
  const s = setup({ replies: [riceSale()] });
  await s.text('Sold three bags of rice, 2,500 each. Mama Tobi $2.02 on credit.');
  assert.match(s.last(), /Let me check/);
  assert.equal(s.lines(), 0);
});

test('questions are answered from the book without a model', async () => {
  const s = setup({ replies: [riceSale()] });
  await s.text(RICE);
  await s.text('Who owes me?');
  assert.match(s.last(), /Mama Tobi: ₦5,000/);
  await s.text('How much does Mama Tobi owe me?');
  assert.equal(s.last(), 'Mama Tobi owes you ₦5,000.');
  await s.text('How much did I sell today?');
  assert.match(s.last(), /sold ₦7,500/);
  await s.text('What sold most this week?');
  assert.match(s.last(), /1\. Rice: 3 bags, ₦7,500/);
  assert.equal(s.proposed.length, 1);
});

test('stock: low warning and overselling', async () => {
  const s = setup({ replies: [rec({ type: 'stock_count', item: 'rice', unit: 'bag', qty: 4 }), rec(sale('rice', 'bag', 3, 2500)), rec(sale('rice', 'bag', 3, 2500))] });
  await s.text('4 bags of rice left');
  await s.text('sold 3 bags of rice 2500 each');
  assert.match(s.last(), /1 bag ⚠️/);
  await s.text('sold 3 bags of rice 2500 each');
  assert.match(s.last(), /sold more than I thought/);
});

test('the evening summary goes out once a day, and speaks when asked to', async () => {
  const s = setup({ replies: [riceSale()] });
  await s.text(RICE);
  await s.text('/voice');
  assert.equal(await sendDaily(s.book, s.agent), 1);
  assert.match(s.last(), /Sold: ₦7,500 \(₦2,500 cash, ₦5,000 on credit\)/);
  assert.match(s.io.spoken, /Mama Tobi owes you 5,000 naira/);
  assert.equal(await sendDaily(s.book, s.agent), 0);
});

test('the day turns over at midnight in Lagos, not in UTC', async () => {
  const s = setup({ replies: [rec(sale('rice', 'bag', 1, 2500))] });
  s.clock.now = Date.parse('2026-12-28T22:30:00Z');
  await s.text('one bag of rice 2500');
  s.clock.now = Date.parse('2026-12-28T23:30:00Z');
  await s.text('How much did I sell today?');
  assert.match(s.last(), /sold ₦0/);
  await s.text('How much did I sell yesterday?');
  assert.match(s.last(), /sold ₦2,500/);
});

test('each chat has its own book, and group chats are ignored', async () => {
  const s = setup({ replies: [riceSale()] });
  await s.text(RICE);
  assert.deepEqual(s.book.debts(8), []);
  await s.agent.handle({ update_id: 1, message: { chat: { id: -5, type: 'group' }, text: RICE } });
  assert.equal(s.proposed.length, 1);
});

test('the daily limit stops calls and writes nothing', async () => {
  const s = setup({ replies: [riceSale()], limit: 1 });
  await s.text(RICE);
  await s.text(RICE);
  assert.match(s.last(), /all I can take today/);
  assert.equal(s.lines(), 2);
});

test('model output: finds JSON inside other text, refuses the rest', () => {
  assert.equal(parseProposal('```json\n{"intent":"undo"}\n```').intent, 'undo');
  assert.throws(() => parseProposal('sorry'));
  assert.throws(() => parseProposal('{"intent":"delete everything"}'));
});
