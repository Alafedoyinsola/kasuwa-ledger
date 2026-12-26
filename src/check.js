// The language model only proposes. This file decides what may be written:
// every figure, item and name must trace back to the trader's own words.
import { toKobo, toMilli, lineTotal, naira, amountOf, title } from './money.js';
import { numbersIn, tokens } from './numbers.js';

const TYPES = new Set(['sale_cash', 'sale_credit', 'payment', 'debt', 'stock_in', 'stock_count', 'expense']);
const SALE = new Set(['sale_cash', 'sale_credit']);
const MAX_QTY = 100_000, MAX_NAIRA = 1e9;

export const singular = (w) => (w.length > 3 && /[^s]s$/.test(w) ? w.replace(/(x|ch|sh)es$/, '$1').replace(/s$/, '') : w);
const clean = (s) => (typeof s === 'string' ? s.trim().replace(/\s+/g, ' ').slice(0, 60) : '');
const num = (n) => { const v = typeof n === 'string' ? Number(n.replace(/[,₦\s]/g, '')) : n; return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null; };
const near = (a, b) => Math.abs(a - b) < 0.005;

export function distance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
}

const inShort = (r) => {
  const what = [r.qtyMilli && amountOf(r.qtyMilli, r.unit), r.item && title(r.item)].filter(Boolean).join(' of ');
  const money = r.amountKobo ? naira(r.amountKobo) : '';
  if (r.type === 'payment') return `${r.customer} paid ${money}`;
  if (r.type === 'debt') return `${r.customer} owed ${money} from before`;
  if (r.type === 'expense') return `you spent ${money} on ${r.item ?? 'something'}`;
  if (r.type === 'stock_in') return `you bought in ${what}`;
  if (r.type === 'stock_count') return `you have ${what} left`;
  return `you sold ${what} for ${money}${r.customer ? ` on credit to ${r.customer}` : ''}`;
};

const squash = (s) => s.toLowerCase().replace(/[^\p{L}\d]/gu, '');
/** "Mamatobi" and "Mama Tobi" are one person. */
export const sameName = (customers, name) => customers.find((c) => squash(c) === squash(name));

/** A payment larger than the debt is usually a misheard number or the wrong person. Run once names are settled. */
export function overpaid(entries, book, chat) {
  const extra = {}, doubts = [];
  for (const r of entries) {
    if (r.type === 'sale_credit' || r.type === 'debt') extra[r.customer] = (extra[r.customer] ?? 0) + r.amountKobo;
    if (r.type !== 'payment') continue;
    const owed = book.debtOf(chat, r.customer) + (extra[r.customer] ?? 0);
    if (r.amountKobo > owed) doubts.push(`${r.customer} paid ${naira(r.amountKobo)} (the book says they owe ${naira(Math.max(0, owed))})`);
    extra[r.customer] = (extra[r.customer] ?? 0) - r.amountKobo;
  }
  return doubts;
}

/**
 * @returns {{entries:object[], missing:string[], doubts:string[], similar:{heard:string,known:string}[], fresh:string[], notes:string[]}}
 * missing: the trader must supply it. doubts: the trader must confirm it. fresh: names not in the book yet.
 */
export function check(proposed, words, book, chat) {
  const out = { entries: [], missing: [], doubts: [], similar: [], fresh: [], notes: [] };
  const said = numbersIn(words);
  const heard = new Set(tokens(words).map(singular));
  const saidNumber = (v) => said.some((n) => near(n, v));
  const known = book.items(chat), customers = book.customers(chat);
  const list = (Array.isArray(proposed) ? proposed : []).filter((e) => e && TYPES.has(e.type)).slice(0, 20);

  const itemName = (raw, unit) => {
    let s = clean(raw).toLowerCase();
    if (unit) s = s.replace(new RegExp(`^${unit.replace(/[^\p{L} ]/gu, '')}s?(es)? (of )?`, 'u'), '');
    s = s.replace(/^\p{L}+ of /u, '');
    return known.find((k) => singular(k.item) === singular(s))?.item ?? s;
  };
  const prepared = list.map((e) => {
    const unit = singular(clean(e.unit).toLowerCase()).replace(/^(each|piece|unit|naira|none|null)$/, '');
    const item = clean(e.item) ? itemName(e.item, unit) : '';
    return { type: e.type, item, unit: unit || (known.find((k) => k.item === item)?.unit ?? ''), qty: num(e.qty), price: num(e.unit_price), total: num(e.total), customer: clean(e.customer).replace(/\./g, '') };
  });

  // "Sold three, two on credit": the cash part (one) was never said, but one + two = three was.
  const saleSum = (e) => prepared.filter((o) => SALE.has(o.type) && o.item === e.item && o.unit === e.unit).reduce((n, o) => n + (o.qty ?? 0), 0);
  const qtyOk = (e) => saidNumber(e.qty) || (e.qty === 1 && (heard.has('a') || heard.has('an'))) || (SALE.has(e.type) && saidNumber(saleSum(e)) && prepared.some((o) => o !== e && SALE.has(o.type) && o.item === e.item && saidNumber(o.qty)));

  for (const e of prepared) {
    const label = e.item ? title(e.item) : 'that';
    const needsItem = SALE.has(e.type) || e.type.startsWith('stock');
    if (needsItem && !e.item) { out.missing.push('What did you sell or buy?'); continue; }
    if (needsItem && !e.qty) { out.missing.push(`How many ${label}?`); continue; }
    if (e.qty > MAX_QTY || e.price > MAX_NAIRA || e.total > MAX_NAIRA) { out.missing.push(`That number for ${label} looks too big. Please say it again.`); continue; }
    if (needsItem && !qtyOk(e)) out.doubts.push(`${amountOf(toMilli(e.qty), e.unit)} of ${label}`);
    if (needsItem && !tokens(e.item).some((t) => heard.has(singular(t)))) out.doubts.push(`the item is ${label}`);

    const row = { type: e.type, item: e.item || null, unit: needsItem ? e.unit : '', customer: null };
    if (needsItem) row.qtyMilli = toMilli(e.qty);

    if (SALE.has(e.type)) {
      const remembered = !e.price && !e.total ? book.lastPrice(chat, e.item, e.unit) : null;
      if (e.price && (saidNumber(e.price) || !e.total)) {
        row.unitKobo = toKobo(e.price);
        row.amountKobo = lineTotal(row.qtyMilli, row.unitKobo);
        const fromTotal = said.some((t) => said.some((q) => q > 0 && near(t / q, e.price)));
        if (!saidNumber(e.price)) { if (fromTotal) out.notes.push(`${label}: I worked out ${naira(row.unitKobo)} each from the total.`); else out.doubts.push(`${label} at ${naira(row.unitKobo)} each`); }
      } else if (e.total) {
        row.amountKobo = toKobo(e.total);
        row.unitKobo = Math.round((row.amountKobo * 1000) / row.qtyMilli);
        if (!saidNumber(e.total)) out.doubts.push(`${naira(row.amountKobo)} in total for ${label}`);
      } else if (remembered) {
        row.unitKobo = remembered;
        row.amountKobo = lineTotal(row.qtyMilli, remembered);
        out.notes.push(`${label}: you didn't say a price, so I used your last one, ${naira(remembered)}.`);
      } else { out.missing.push(`How much was each ${e.unit ? `${e.unit} of ` : ''}${label}?`); continue; }
    } else if (e.type === 'stock_in') {
      if (e.price && saidNumber(e.price)) { row.unitKobo = toKobo(e.price); row.amountKobo = lineTotal(row.qtyMilli, row.unitKobo); }
      else if (e.total && saidNumber(e.total)) { row.amountKobo = toKobo(e.total); row.unitKobo = Math.round((row.amountKobo * 1000) / row.qtyMilli); }
    } else if (!needsItem) {
      const amount = e.total ?? e.price;
      if (!amount) { out.missing.push(e.type === 'expense' ? `How much did you spend on ${label}?` : `How much ${e.type === 'payment' ? 'did they pay' : 'do they owe'}?`); continue; }
      row.amountKobo = toKobo(amount);
      if (!saidNumber(amount)) out.doubts.push(`the amount is ${naira(row.amountKobo)}`);
      if (e.type !== 'expense') row.item = null;
    }

    if (['sale_credit', 'payment', 'debt'].includes(e.type)) {
      if (!e.customer || /^(customer|someone|unknown|him|her|them|null)$/i.test(e.customer)) { out.missing.push(e.type === 'payment' ? 'Who paid you?' : 'Who took it on credit?'); continue; }
      const name = title(e.customer.toLowerCase());
      const exact = sameName(customers, name);
      row.customer = exact ?? name;
      if (!tokens(name).every((t) => heard.has(singular(t)))) out.doubts.push(`the customer is ${name}`);
      if (!exact) {
        const close = customers.map((c) => [c, distance(c.toLowerCase(), name.toLowerCase())]).filter(([c, d]) => d <= 2 && d <= c.length / 3).sort((a, b) => a[1] - b[1])[0];
        if (close && !out.similar.some((s) => s.heard === name)) out.similar.push({ heard: name, known: close[0] });
        else if (!close && !out.fresh.includes(name)) out.fresh.push(name);
      }
    }
    out.entries.push(row);
  }

  // Pidgin "don pay" means "has paid", and speech models hear "don't pay". Never guess which one it was.
  const no = words.match(/\b(?:do|did|does|has|have)n['’]?t\b|\b(?:never|not)\b/i)?.[0];
  if (no && out.entries.length) out.doubts.push(`I heard “${no.toLowerCase()}”, but I understood: ${out.entries.map(inShort).join('; ')}`);
  if (!out.entries.length && !out.missing.length) out.missing.push('I didn’t catch a sale, payment or stock in that. Please say it another way.');
  return out;
}
