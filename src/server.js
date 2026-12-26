import { createServer } from 'node:http';
import { timingSafeEqual, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { openBook } from './db.js';
import { createAgent } from './agent.js';
import { bookPage, homePage } from './page.js';

const hash = (s) => createHash('sha256').update(String(s)).digest();
const HEADERS = {
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex', 'cache-control': 'no-store',
};

export function createApp({ book, agent, secret }) {
  if (!secret || secret.length < 24) throw new Error('WEBHOOK_SECRET is missing or too short');
  return createServer(async (req, res) => {
    const send = (code, body, type = 'text/html; charset=utf-8') => { res.writeHead(code, { ...HEADERS, 'content-type': type }); res.end(body); };
    try {
      const path = new URL(req.url, 'http://x').pathname;
      if (req.method === 'POST' && path === '/telegram') {
        if (!timingSafeEqual(hash(req.headers['x-telegram-bot-api-secret-token'] ?? ''), hash(secret))) return send(401, 'no', 'text/plain');
        let size = 0; const parts = [];
        for await (const c of req) { size += c.length; if (size > 1e6) return send(413, 'too big', 'text/plain'); parts.push(c); }
        // Answer only when the work is done, so the Sprite stays awake for it.
        const began = Date.now();
        await agent.handle(JSON.parse(Buffer.concat(parts)));
        console.log(`${new Date(began).toISOString()} update handled in ${Date.now() - began} ms${req.destroyed || res.destroyed ? ', but the caller had gone' : ''}`);
        return send(200, 'ok', 'text/plain');
      }
      if (req.method !== 'GET') return send(405, 'no', 'text/plain');
      if (path === '/') return send(200, homePage());
      if (path === '/health') return send(200, 'ok', 'text/plain');
      const trader = path.match(/^\/book\/([0-9a-f]{48})$/)?.[1];
      const found = trader && book.traderByToken(trader);
      return found ? send(200, bookPage(book, found)) : send(404, 'Not found', 'text/plain');
    } catch (e) { console.error('request failed:', e.message); if (!res.headersSent) send(500, 'error', 'text/plain'); }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const book = openBook(process.env.BOOK ?? 'data/book.db');
  const agent = createAgent({ book, io: await import('./gateway.js'), baseUrl: process.env.BASE_URL ?? '' });
  const port = Number(process.env.PORT ?? 8080);
  createApp({ book, agent, secret: process.env.WEBHOOK_SECRET }).listen(port, () => console.log(`Kasuwa Ledger on ${port}`));
}
