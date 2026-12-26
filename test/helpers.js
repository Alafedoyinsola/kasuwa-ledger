import { openBook } from '../src/db.js';
import { createAgent } from '../src/agent.js';

export const CHAT = 7;
export const T0 = Date.parse('2026-12-28T10:00:00Z');
export function setup({ replies = [], heard = [], limit } = {}) {
  const clock = { now: T0 };
  const book = openBook(':memory:', () => clock.now);
  const sent = [], proposed = [];
  const io = {
    telegram: async (method, body) => { if (method === 'sendMessage') sent.push(body); return {}; },
    propose: async (words) => { proposed.push(words); const r = replies.shift(); if (r instanceof Error) throw r; return r; },
    voiceFile: async () => Buffer.from('x'),
    transcribe: async (_a, terms) => { io.terms = terms; return heard.shift(); },
    speak: async (t) => { io.spoken = t; return Buffer.from('ogg'); },
    sendVoice: async () => { io.voices = (io.voices ?? 0) + 1; },
  };
  const agent = createAgent({ book, io, baseUrl: 'https://x.test', dailyLimit: limit });
  let id = 100;
  const chat = { id: CHAT, type: 'private', first_name: 'Iya Bisi' };
  return {
    book, agent, io, sent, proposed, clock,
    text: (text, u = ++id) => agent.handle({ update_id: u, message: { chat, text } }),
    voice: (v = {}) => agent.handle({ update_id: ++id, message: { chat, voice: { file_id: 'f', duration: 5, file_size: 9000, ...v } } }),
    press: (n = 0) => agent.handle({ update_id: ++id, callback_query: { id: 'c', data: sent.at(-1).reply_markup.inline_keyboard[0][n].callback_data, message: { chat } } }),
    last: () => sent.at(-1)?.text,
    lines: () => book.db.prepare('SELECT count(*) n FROM entries').get().n,
  };
}
export const rec = (...entries) => ({ intent: 'record', entries });
export const sale = (item, unit, qty, unit_price, customer = null) => ({ type: customer ? 'sale_credit' : 'sale_cash', item, unit, qty, unit_price, total: null, customer });
