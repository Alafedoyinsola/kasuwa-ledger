import { naira, amountOf, title } from './money.js';
import { period } from './db.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const CSS = `
:root{--paper:#f6f3ea;--ink:#1d2b26;--rule:#c9d6cf;--soft:#5b6b64;--green:#0d6b4a;--red:#b3362a;--card:#fffdf6}
@media(prefers-color-scheme:dark){:root{--paper:#14201c;--ink:#ecefe6;--rule:#31453d;--soft:#a3b3ab;--green:#6fd0a5;--red:#f0897c;--card:#1b2a25}}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.5 Georgia,'Times New Roman',serif}
main{max-width:44rem;margin:0 auto;padding:2rem 1.1rem 4rem}h1{font-size:1.9rem;line-height:1.15;margin:0 0 .2rem}h2{font-size:1.1rem;margin:2.2rem 0 .5rem;color:var(--green)}
p{margin:.3rem 0}.soft{color:var(--soft)}.big{font-size:2.6rem;line-height:1.1;margin:1.4rem 0 .1rem;font-variant-numeric:tabular-nums}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}td{padding:.55rem .2rem;border-bottom:1px solid var(--rule);vertical-align:top}td:last-child{text-align:right;white-space:nowrap}
.minus{color:var(--red)}.gone{text-decoration:line-through;color:var(--soft)}small{display:block;color:var(--soft)}
blockquote{margin:1rem 0;padding:.9rem 1.1rem;background:var(--card);border-left:4px solid var(--green)}a{color:var(--green)}`;
const shell = (t, body) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(t)}</title><style>${CSS}</style><main>${body}</main></html>`;
const table = (rows, none) => (rows.length ? `<table>${rows.map(([a, b, c = '']) => `<tr class="${c}"><td>${a}</td><td>${b}</td></tr>`).join('')}</table>` : `<p class="soft">${none}</p>`);

const LABEL = { sale_cash: 'Sold for cash', sale_credit: 'On credit to', payment: 'Paid back by', debt: 'Owed from before by', stock_in: 'Bought in', stock_count: 'Counted', expense: 'Spent' };

export function bookPage(book, trader) {
  const chat = trader.chat_id;
  const t = book.totals(chat, ...period('today', book.clock()));
  const time = (ms) => new Date(ms).toLocaleString('en-GB', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const rows = book.recent(chat).map((e) => [
    `${esc(e.item ? title(e.item) : '')}${e.qty_milli != null ? ` · ${esc(amountOf(e.qty_milli, e.unit))}` : ''}<small>${LABEL[e.type]} ${esc(e.customer)} · ${time(e.created_at)}${e.undone ? ' · undone' : ''}</small>`,
    e.amount_kobo ? naira(e.amount_kobo) : '', e.undone ? 'gone' : '']);
  return shell(`${trader.name ?? 'My'} book`, `
<h1>${esc(trader.name ? `${trader.name}’s book` : 'Your book')}</h1><p class="soft">Read only. To change anything, tell the bot.</p>
<p class="big">${naira(t.sales)}</p><p>sold today: ${naira(t.cash)} cash, ${naira(t.credit)} on credit</p>
<p>Cash you should have from today: <strong>${naira(t.inHand)}</strong></p>
<h2>Who owes you</h2>${table(book.debts(chat).filter((d) => d.owed > 0).map((d) => [esc(d.customer), naira(d.owed)]), 'Nobody owes you anything.')}
<h2>Left in stock</h2>${table(book.stock(chat).map((s) => [`${esc(title(s.item))}${s.low ? '<small>running low</small>' : ''}`, s.left < 0 ? 'count again' : esc(amountOf(s.left, s.unit)), s.low ? 'minus' : '']), 'No stock counted yet.')}
<h2>Latest lines</h2>${table(rows, 'Nothing written yet.')}`);
}

export const homePage = () => shell('Kasuwa Ledger', `
<h1>Kasuwa Ledger</h1><p class="soft">A sales book for market traders that you talk to.</p>
<blockquote>“Sold three bags of rice, two thousand five hundred each. Mama Tobi took two on credit.”</blockquote>
<p>Send that as a voice note on Telegram. The agent writes it down, does the sums, remembers who owes what, and sums up your day when you ask.</p>
<p>It only writes what you said. If it isn’t sure of a number or a name, it asks first.</p>
<p><a href="https://t.me/kasuwa_ledger_bot">Open the bot on Telegram</a></p>`);
