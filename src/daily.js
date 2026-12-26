// Run at 8 PM Lagos time by a Sprite automation. Safe to run twice: each trader gets one summary a day.
import { fileURLToPath } from 'node:url';
import { openBook, dayKey } from './db.js';
import { createAgent } from './agent.js';

export async function sendDaily(book, agent) {
  const now = book.clock(), day = dayKey(now);
  let sent = 0;
  for (const t of book.activeTraders(now - 7 * 24 * 3600e3)) {
    if (!book.claimSummary(t.chat_id, day)) continue;
    try { await agent.summary(t.chat_id); sent++; } catch (e) { book.releaseSummary(t.chat_id, day); console.error('summary failed:', e.message); }
  }
  return sent;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const book = openBook(process.env.BOOK ?? 'data/book.db');
  console.log(`sent ${await sendDaily(book, createAgent({ book, io: await import('./gateway.js') }))} summaries`);
  book.close();
}
