import { check, overpaid, sameName } from './check.js';
import { naira, amountOf, title } from './money.js';
import { debtsText, stockText, salesText, topText, expensesText, summaryText, summarySpoken } from './reports.js';

const HELP = `I keep your sales book. Just talk to me, by voice note or text:

🎤 “Sold three bags of rice, 2,500 each. Mama Tobi took two on credit.”
🎤 “Mama Tobi don pay two thousand.”
🎤 “I have 12 bags of rice left.”
🎤 “Who owes me?”  ·  “What sold most this week?”

/undo takes back the last thing I wrote
/summary shows today
/book opens your book as a page
/voice makes me speak the summary too

I only write what you said. If I’m not sure, I ask first.`;

// Common questions need no language model at all.
const QUICK = [
  [/^(\/undo|undo( (that|it|the last( one)?))?|cancel (that|the last( one)?))[.!]?$/i, () => ({ intent: 'undo' })],
  [/^(\/debts|who (dey )?(owes?|is owing|dey owe) me( money)?)[?.!]*$/i, () => ({ intent: 'question', question: { about: 'debts' } })],
  [/^how much (does |do |is |dey )?(.{2,40}?) (dey )?(owes?|owing) me[?.!]*$/i, (m) => ({ intent: 'question', question: { about: 'debts', customer: m[2] } })],
  [/^(\/stock|what('s| is) left( in stock)?|(my )?stock)[?.!]*$/i, () => ({ intent: 'question', question: { about: 'stock' } })],
  [/^what sold (the )?most( (today|yesterday|this week|this month))?[?.!]*$/i, (m) => ({ intent: 'question', question: { about: 'top', period: { today: 'today', yesterday: 'yesterday', 'this month': 'month' }[m[3]?.toLowerCase()] ?? 'week' } })],
  [/^how much (did|have) i (sell|sold|make|made)( (today|yesterday|this week|this month))?[?.!]*$/i, (m) => ({ intent: 'question', question: { about: 'sales', period: { yesterday: 'yesterday', 'this week': 'week', 'this month': 'month' }[m[4]?.toLowerCase()] ?? 'today' } })],
];

export function createAgent({ book, io, baseUrl = '', dailyLimit = 60 }) {
  const say = (chat, text, buttons) => io.telegram('sendMessage', {
    chat_id: chat, text, link_preview_options: { is_disabled: true },
    ...(buttons && { reply_markup: { inline_keyboard: [buttons.map(([t, d]) => ({ text: t, callback_data: d }))] } }),
  });

  function receipt(chat, entries, notes) {
    const lines = ['✅ Written down'];
    for (const e of entries) {
      const what = e.item && title(e.item);
      const qty = e.qtyMilli != null && amountOf(e.qtyMilli, e.unit);
      const sum = e.unitKobo != null ? `${qty} × ${naira(e.unitKobo)} = ${naira(e.amountKobo)}` : qty;
      if (e.type === 'sale_cash') lines.push(`• ${what}: ${sum}, cash`);
      if (e.type === 'sale_credit') lines.push(`• ${what}: ${sum}, on credit to ${e.customer}`);
      if (e.type === 'payment') lines.push(`• ${e.customer} paid ${naira(e.amountKobo)}`);
      if (e.type === 'debt') lines.push(`• ${e.customer} owed ${naira(e.amountKobo)} from before`);
      if (e.type === 'stock_in') lines.push(`• Bought in ${what}: ${sum}`);
      if (e.type === 'stock_count') lines.push(`• Counted ${what}: ${qty}`);
      if (e.type === 'expense') lines.push(`• Spent ${naira(e.amountKobo)}${what ? ` on ${what.toLowerCase()}` : ''}`);
    }
    for (const c of new Set(entries.map((e) => e.customer).filter(Boolean))) {
      const owed = book.debtOf(chat, c);
      lines.push(owed > 0 ? `👤 ${c} now owes ${naira(owed)}` : owed < 0 ? `👤 You owe ${c} ${naira(-owed)}` : `👤 ${c} owes nothing now`);
    }
    for (const s of book.stock(chat)) {
      if (!entries.some((e) => e.item === s.item && e.unit === s.unit)) continue;
      lines.push(s.left < 0 ? `📦 ${title(s.item)}: you sold more than I thought you had. Tell me how many are left.` : `📦 ${title(s.item)} left: ${amountOf(s.left, s.unit)}${s.low ? ' ⚠️ running low' : ''}`);
    }
    return [...lines, ...notes.map((n) => `ℹ️ ${n}`)].join('\n');
  }

  async function write(chat, key, words, entries, notes = []) {
    const { id, duplicate } = book.record(chat, key, words, entries);
    book.clearPending(chat);
    if (!duplicate) await say(chat, receipt(chat, entries, notes), [['↩️ Undo', `undo:${id}`]]);
  }

  async function settle(chat, key, words, checked, spoken = checked.spoken) {
    checked.spoken = spoken;
    if (checked.missing.length) {
      book.setPending(chat, 'missing', words, { spoken });
      return say(chat, `${checked.missing[0]}\n\nNothing is written yet.`);
    }
    if (checked.similar.length) {
      const [s] = checked.similar;
      const id = book.setPending(chat, 'similar', words, checked);
      return say(chat, `I heard “${s.heard}”. Is that ${s.known}, who is already in your book?`, [[`Yes, ${s.known}`, `same:${id}`], ['No, someone new', `new:${id}`]]);
    }
    if (spoken && checked.fresh.length) {
      const id = book.setPending(chat, 'name', words, checked);
      return say(chat, `I heard a new name: “${checked.fresh[0]}”. Is that how you write it?\n\nIf not, type the right name.`, [[`Yes, ${checked.fresh[0]}`, `name:${id}`], ['❌ Cancel', `no:${id}`]]);
    }
    checked.doubts.push(...overpaid(checked.entries, book, chat));
    if (checked.doubts.length) {
      const id = book.setPending(chat, 'confirm', words, checked);
      return say(chat, `Let me check before I write it:\n${checked.doubts.map((d) => `• ${d}`).join('\n')}\n\nIs that right?`, [['✅ Yes, write it', `ok:${id}`], ['❌ No', `no:${id}`]]);
    }
    return write(chat, key, words, checked.entries, checked.notes);
  }

  /** Puts the settled name on every line, and drops doubts about the misheard one. */
  function rename(c, from, to) {
    for (const e of c.entries) if (e.customer === from) e.customer = to;
    if (from !== to) c.doubts = c.doubts.filter((d) => !d.includes(from));
  }

  function nameGiven(chat, key, p, typed) {
    const heard = p.payload.fresh.shift();
    const name = typed ? title(typed.toLowerCase().trim()) : heard;
    rename(p.payload, heard, sameName(book.customers(chat), name) ?? name);
    return settle(chat, key, p.words, p.payload);
  }

  async function undo(chat, key, id) {
    const gone = book.undo(chat, key, id);
    if (!gone) return say(chat, id ? 'That one was already undone.' : 'There is nothing to undo.');
    const what = gone.map((e) => [e.customer, e.item && title(e.item), e.qty_milli != null && amountOf(e.qty_milli, e.unit), e.amount_kobo ? naira(e.amount_kobo) : ''].filter(Boolean).join(', '));
    return say(chat, `↩️ Undone:\n${what.map((w) => `• ${w}`).join('\n')}`);
  }

  function answer(chat, q) {
    if (q?.about === 'debts') return debtsText(book, chat, q.customer);
    if (q?.about === 'stock') return stockText(book, chat);
    if (q?.about === 'top') return topText(book, chat, q.period);
    if (q?.about === 'expenses') return expensesText(book, chat, q.period);
    if (q?.about === 'sales') return salesText(book, chat, q.period);
    return 'I can tell you your sales, debts, stock, expenses and what sold most.';
  }

  async function summary(chat, spoken = book.trader(chat).speak) {
    await say(chat, summaryText(book, chat));
    if (spoken) await io.sendVoice(chat, await io.speak(summarySpoken(book, chat)));
  }

  function refuse(chat) {
    book.clearPending(chat);
    return say(chat, 'OK, I wrote nothing. Please say it again.');
  }

  async function onText(chat, key, text, sure = true, spoken = false) {
    const cmd = text.match(/^\/(\w+)/)?.[1];
    if (cmd === 'start' || cmd === 'help') return say(chat, HELP);
    if (cmd === 'summary') return summary(chat);
    if (cmd === 'book') return say(chat, `Your book: ${baseUrl}/book/${book.trader(chat).page_token}\n\nAnyone with this link can read it, so keep it to yourself.`);
    if (cmd === 'voice') {
      const on = !book.trader(chat).speak;
      book.setSpeak(chat, on);
      return say(chat, on ? '🔊 I’ll speak the summary too.' : '🔇 I’ll only write the summary.');
    }
    const open = book.pending(chat);
    if (open && /^(no|nope|cancel|cancel (it|that)|never ?mind|forget it)[.!]*$/i.test(text.trim())) return refuse(chat);
    if (open?.kind === 'confirm' && /^(yes|yes,? write it|correct|na so|ok(ay)?)[.!]*$/i.test(text.trim())) return write(chat, key, open.words, open.payload.entries, open.payload.notes);
    const quick = QUICK.map(([re, fn]) => [text.trim().match(re), fn]).find(([m]) => m);
    if (open?.kind === 'name' && !quick) {
      if (/^(yes|correct|na so|ok(ay)?)[.!]*$/i.test(text.trim())) return nameGiven(chat, key, open);
      if (!spoken && /^\p{L}[\p{L}'.-]*( \p{L}[\p{L}'.-]*){0,3}$/u.test(text.trim())) return nameGiven(chat, key, open, text.replace(/\./g, ''));
    }
    const waiting = quick ? null : open;
    const words = waiting?.kind === 'missing' ? `${waiting.words.replace(/[.\s]+$/, '')}. ${text}` : text;
    let plan = quick?.[1](quick[0]);
    if (!plan) {
      if (!book.spend(chat, dailyLimit)) return say(chat, 'That’s all I can take today. Nothing was written. Please send it again tomorrow.');
      plan = await io.propose(words);
    }
    if (plan.intent === 'undo') return undo(chat, key);
    if (plan.intent === 'question') return say(chat, answer(chat, plan.question));
    if (plan.intent === 'other' && !plan.entries?.length) return say(chat, 'I only keep your sales book. Tell me what you sold, or ask “Who owes me?”');
    const checked = check(plan.entries, words, book, chat);
    if (!sure && !checked.missing.length) checked.doubts.unshift(`I heard: “${text}”`);
    return settle(chat, key, words, checked, spoken || !!(waiting?.kind === 'missing' && waiting.payload.spoken));
  }

  async function onButton(chat, key, data) {
    const [action, arg] = String(data).split(':');
    if (action === 'undo') return undo(chat, key, Number(arg));
    const p = book.pending(chat);
    if (!p || p.id !== arg) return say(chat, 'That question is old now. Please tell me again.');
    if (action === 'no') return refuse(chat);
    const c = p.payload;
    if (action === 'ok') return write(chat, key, p.words, c.entries, c.notes);
    if (action === 'name') return nameGiven(chat, key, p);
    if (action !== 'same' && action !== 'new') return undefined;
    const s = c.similar.shift();
    if (action === 'same') rename(c, s.heard, s.known);
    return settle(chat, key, p.words, c);
  }

  async function onVoice(chat, key, voice) {
    if (voice.duration > 120 || voice.file_size > 10e6) return say(chat, 'That voice note is too long for me. Please keep it under two minutes.');
    if (!book.spend(chat, dailyLimit)) return say(chat, 'That’s all I can take today. Nothing was written. Please send it again tomorrow.');
    const terms = [...book.items(chat).map((i) => i.item), ...book.customers(chat)];
    const { text, confidence } = await io.transcribe(await io.voiceFile(voice.file_id), [...new Set(terms)]);
    if (!text) return say(chat, 'I couldn’t hear any words in that. Nothing is written. Please try again.');
    await say(chat, `🎤 “${text}”`);
    return onText(chat, key, text.replace(/^\/+/, ''), confidence >= 0.6, true);
  }

  const queues = new Map();
  /** Handles one Telegram update. Each chat is served in order, and a repeat delivery does nothing. */
  function handle(update) {
    const msg = update.message ?? update.callback_query?.message;
    const chat = msg?.chat?.id;
    if (!chat || msg.chat.type !== 'private') return Promise.resolve();
    const run = async () => {
      if (book.wasSeen(update.update_id)) return;
      const key = `tg:${update.update_id}`;
      book.trader(chat, msg.chat.first_name);
      try {
        if (update.callback_query) {
          await io.telegram('answerCallbackQuery', { callback_query_id: update.callback_query.id }).catch(() => {});
          await onButton(chat, key, update.callback_query.data);
        } else if (msg.voice) await onVoice(chat, key, msg.voice);
        else if (msg.text) await onText(chat, key, msg.text.slice(0, 1000));
        else await say(chat, 'Send me a voice note or a text about your sales.');
      } catch (e) {
        console.error('update failed:', e.message);
        await say(chat, book.wasWritten(chat, key)
          ? 'I did write that down, but couldn’t send the receipt. See /book, or /undo to take it back.'
          : 'Something went wrong on my side. Nothing was written. Please send it again in a minute.').catch(() => {});
      }
      book.markSeen(update.update_id);
    };
    const next = (queues.get(chat) ?? Promise.resolve()).then(run);
    queues.set(chat, next.catch(() => {}).finally(() => { if (queues.get(chat) === tail) queues.delete(chat); }));
    const tail = queues.get(chat);
    return next;
  }
  return { handle, summary };
}
