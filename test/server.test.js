import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.js';
import { setup, rec, sale, CHAT } from './helpers.js';

const secret = 'test-only-secret-0123456789abcdef';
async function serve(t, s) {
  const app = createApp({ book: s.book, agent: s.agent, secret }).listen(0);
  await new Promise((r) => app.once('listening', r));
  t.after(() => { app.closeAllConnections(); app.close(); });
  return `http://127.0.0.1:${app.address().port}`;
}
const update = { update_id: 1, message: { chat: { id: CHAT, type: 'private', first_name: '<b>Bisi' }, text: 'one bag of rice 2500' } };
const post = (url, token) => fetch(`${url}/telegram`, { method: 'POST', headers: { 'x-telegram-bot-api-secret-token': token }, body: JSON.stringify(update) });

test('the webhook needs the secret, and answers after the work is done', async (t) => {
  const s = setup({ replies: [rec(sale('rice', 'bag', 1, 2500))] });
  const url = await serve(t, s);
  assert.equal((await post(url, 'wrong')).status, 401);
  assert.equal(s.lines(), 0);
  assert.equal((await post(url, secret)).status, 200);
  assert.equal(s.lines(), 1);
});

test('the book page opens only with its link, and escapes what it shows', async (t) => {
  const s = setup({ replies: [rec(sale('rice', 'bag', 1, 2500))] });
  const url = await serve(t, s);
  await post(url, secret);
  assert.equal((await fetch(`${url}/book/${'0'.repeat(48)}`)).status, 404);
  assert.equal((await fetch(`${url}/book/`)).status, 404);
  const res = await fetch(`${url}/book/${s.book.trader(CHAT).page_token}`);
  const html = await res.text();
  assert.match(html, /₦2,500/);
  assert.ok(!html.includes('<b>Bisi'));
  assert.match(res.headers.get('content-security-policy'), /default-src 'none'/);
});

test('a missing or short secret stops the server from starting', () => {
  assert.throws(() => createApp({ secret: '' }), /WEBHOOK_SECRET/);
});
