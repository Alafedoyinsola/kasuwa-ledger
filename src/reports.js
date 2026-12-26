import { naira, amountOf, title } from './money.js';
import { period } from './db.js';

const WHEN = { today: 'Today', yesterday: 'Yesterday', week: 'Last 7 days', month: 'Last 30 days', all: 'Since you started' };
const when = (p) => (p in WHEN ? p : 'today');

export function debtsText(book, chat, customer) {
  const debts = book.debts(chat);
  if (customer) {
    const want = customer.toLowerCase();
    const hit = debts.find((d) => d.customer.toLowerCase() === want) ?? debts.find((d) => d.customer.toLowerCase().includes(want));
    if (hit) return hit.owed > 0 ? `${hit.customer} owes you ${naira(hit.owed)}.` : `You owe ${hit.customer} ${naira(-hit.owed)}. They paid more than they owed.`;
    const known = book.customers(chat).some((c) => c.toLowerCase() === want);
    return known ? `${title(want)} owes you nothing.` : `I have no one called ${title(want)} in the book.`;
  }
  const owing = debts.filter((d) => d.owed > 0);
  if (!owing.length) return 'Nobody owes you anything in the book.';
  return [`People owe you ${naira(owing.reduce((n, d) => n + d.owed, 0))}:`, ...owing.map((d) => `• ${d.customer}: ${naira(d.owed)}`)].join('\n');
}

export function stockText(book, chat) {
  const stock = book.stock(chat);
  if (!stock.length) return 'I don’t know your stock yet. Tell me, for example: “I have 12 bags of rice left.”';
  return ['Left in stock:', ...stock.map((s) => `• ${title(s.item)}: ${s.left < 0 ? 'the count is off, please count again' : amountOf(s.left, s.unit)}${s.left >= 0 && s.low ? ' ⚠️ low' : ''}`)].join('\n');
}

export function salesText(book, chat, p = 'today') {
  p = when(p);
  const t = book.totals(chat, ...period(p, book.clock()));
  return `${WHEN[p]} you sold ${naira(t.sales)}: ${naira(t.cash)} cash and ${naira(t.credit)} on credit.`;
}

export function topText(book, chat, p = 'week') {
  p = when(p);
  const top = book.topItems(chat, ...period(p, book.clock()));
  if (!top.length) return `${WHEN[p]}: no sales in the book.`;
  return [`${WHEN[p]}, what brought in the most:`, ...top.map((r, i) => `${i + 1}. ${title(r.item)}: ${amountOf(r.qty, r.unit)}, ${naira(r.k)}`)].join('\n');
}

export function expensesText(book, chat, p = 'today') {
  p = when(p);
  return `${WHEN[p]} you spent ${naira(book.totals(chat, ...period(p, book.clock())).spent)}, not counting goods you bought to sell.`;
}

export function summaryText(book, chat) {
  const range = period('today', book.clock());
  const t = book.totals(chat, ...range);
  const top = book.topItems(chat, ...range)[0];
  const lines = ['🌙 Today’s book', `Sold: ${naira(t.sales)} (${naira(t.cash)} cash, ${naira(t.credit)} on credit)`];
  if (t.paid) lines.push(`Debts paid back: ${naira(t.paid)}`);
  if (t.spent) lines.push(`Spent: ${naira(t.spent)}`);
  lines.push(`Cash you should have from today: ${naira(t.inHand)}`);
  if (top) lines.push(`Best seller: ${title(top.item)}, ${amountOf(top.qty, top.unit)}`);
  const owing = book.debts(chat).filter((d) => d.owed > 0);
  if (owing.length) lines.push('', debtsText(book, chat));
  const low = book.stock(chat).filter((s) => s.low);
  if (low.length) lines.push('', `⚠️ Running low: ${low.map((s) => `${title(s.item)} (${s.left < 0 ? 'count again' : amountOf(s.left, s.unit)})`).join(', ')}`);
  return lines.join('\n');
}

/** The same summary, shaped for the ear. */
export function summarySpoken(book, chat) {
  const t = book.totals(chat, ...period('today', book.clock()));
  const say = (k) => `${Math.round(k / 100).toLocaleString('en-US')} naira`;
  const owing = book.debts(chat).filter((d) => d.owed > 0);
  const low = book.stock(chat).filter((s) => s.low);
  return [
    `Good evening. Today you sold ${say(t.sales)}. ${say(t.cash)} was cash, and ${say(t.credit)} was on credit.`,
    `You should have ${say(t.inHand)} in cash from today.`,
    owing.length ? `${owing.slice(0, 3).map((d) => `${d.customer} owes you ${say(d.owed)}`).join('. ')}.` : 'Nobody owes you anything.',
    low.length ? `You are running low on ${low.map((s) => s.item).join(' and ')}.` : '',
  ].filter(Boolean).join(' ');
}
