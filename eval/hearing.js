// Compares speech settings on made-up lines in several computer voices. Counts a line as right
// when every number and the customer's name survive.
import { connectors, MARKET, TITLES } from '../src/gateway.js';
import { numbersIn } from '../src/numbers.js';
const base = (await connectors()).deepgram;
const VOICES = ['thalia', 'orion', 'draco', 'pandora', 'hyperion'];
const LINES = [
  ['Sold three bags of rice, two thousand five hundred each. Mama Tobi took two on credit.', [3, 2500, 2], 'mama tobi'],
  ['Iya Bisi took two bags of garri on credit, one thousand two hundred each.', [2, 1200], 'iya bisi'],
  ['Babatunde don pay four thousand five hundred.', [4500], 'babatunde'],
  ['Alhaja Kudi took five kegs on credit, eight thousand each.', [5, 8000], 'alhaja kudi'],
];
const SETTINGS = {
  'smart format': [{ smart_format: 'true' }, MARKET],
  'plain words': [{ punctuate: 'true' }, MARKET],
  'plain words + titles': [{ punctuate: 'true' }, [...MARKET, ...TITLES]],
  'the same, names already in the book': [{ punctuate: 'true' }, ['Mama Tobi', 'Iya Bisi', 'Babatunde', 'Alhaja Kudi', ...MARKET, ...TITLES]],
};
const score = Object.fromEntries(Object.keys(SETTINGS).map((k) => [k, { right: 0, numbers: 0, names: 0, all: 0, missed: [] }]));
const jobs = VOICES.flatMap((v) => LINES.map((l) => [v, l]));
async function job([voice, [line, nums, name]]) {
  const audio = Buffer.from(await (await fetch(`${base}/v1/speak?model=aura-2-${voice}-en&encoding=opus&container=ogg`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: line }), signal: AbortSignal.timeout(20000) })).arrayBuffer());
  await Promise.all(Object.entries(SETTINGS).map(async ([k, [opts, terms]]) => {
    const p = new URLSearchParams({ model: 'nova-3', language: 'en', ...opts });
    for (const t of terms) p.append('keyterm', t);
    const r = await fetch(`${base}/v1/listen?${p}`, { method: 'POST', headers: { 'content-type': 'audio/ogg' }, body: audio, signal: AbortSignal.timeout(20000) });
    const text = (await r.json()).results?.channels[0].alternatives[0].transcript ?? '';
    const n = numbersIn(text), numsOk = nums.every((x) => n.includes(x)), nameOk = text.toLowerCase().includes(name), s = score[k];
    s.all++; s.numbers += numsOk; s.names += nameOk; s.right += numsOk && nameOk;
    if (!(numsOk && nameOk)) s.missed.push(`${voice}: ${text}`);
  }));
}
let failed = 0;
await Promise.all(Array.from({ length: 5 }, async () => { while (jobs.length) await job(jobs.shift()).catch((e) => { failed++; console.log('failed:', e.message); }); }));
for (const [k, s] of Object.entries(score)) { console.log(`${k}: ${s.right}/${s.all} right (numbers ${s.numbers}, names ${s.names})`); for (const m of s.missed) console.log('   ', m); }
