import test from 'node:test';
import assert from 'node:assert/strict';
import { propose } from '../src/gateway.js';

const good = '{"intent":"undo","entries":[]}';
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
const list = { connections: [{ provider: 'openrouter', gateway_base_url: 'http://gw/or' }, { provider: 'gemini', gateway_base_url: 'http://gw/gem' }] };
function fake(t, handler) {
  const calls = [], real = globalThis.fetch, log = console.error;
  console.error = () => {};
  globalThis.fetch = async (url, init) => { if (String(url).endsWith('/list')) return reply(list); calls.push(String(url)); return handler(String(url), init); };
  t.after(() => { globalThis.fetch = real; console.error = log; });
  return calls;
}

test('when the main model is out of calls, Gemini answers', async (t) => {
  const calls = fake(t, (url) => (url.includes('/or/') ? reply({ error: 'limit' }, 429) : reply({ candidates: [{ content: { parts: [{ text: good }] } }] })));
  const plan = await propose('undo');
  assert.equal(plan.intent, 'undo');
  assert.equal(plan.model, 'gemini:gemini-3.1-flash-lite');
  assert.equal(calls.length, 2);
});

test('a model that answers nonsense is passed over', async (t) => {
  fake(t, (url) => (url.includes('/or/') ? reply({ choices: [{ message: { content: 'Sure! Here you go' } }] }) : reply({ candidates: [{ content: { parts: [{ text: good }] } }] })));
  assert.equal((await propose('undo')).model, 'gemini:gemini-3.1-flash-lite');
});

test('when every model fails it says so instead of guessing', async (t) => {
  const calls = fake(t, () => reply({ error: 'busy' }, 503));
  await assert.rejects(propose('undo'), /no language model answered/);
  assert.equal(calls.length, 4);
});
