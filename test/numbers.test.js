import test from 'node:test';
import assert from 'node:assert/strict';
import { numbersIn } from '../src/numbers.js';
import { naira, amountOf, lineTotal } from '../src/money.js';

const cases = [
  ['three bags of rice, two thousand five hundred each', [3, 2500]],
  ['sold 3 at 2,500 and 4 at 1.5k', [3, 2500, 4, 1500]],
  ['two hundred and fifty', [250]],
  ['two and a half bags', [2.5]],
  ['half bag', [0.5]],
  ['one two three', [1, 2, 3]],
  ['twenty five crates, two dozen eggs', [25, 24]],
  ['₦12,000 and ₦1,250,000', [12000, 1250000]],
  ['5 thousand 500', [5500]],
  ['one hundred and twenty thousand', [120000]],
  ['two rice and three beans', [2, 3]],
  ['she paid', []],
];
for (const [text, want] of cases) test(`numbers: ${text}`, () => assert.deepEqual(numbersIn(text), want));
test('money is exact', () => {
  assert.equal(naira(750000), '₦7,500');
  assert.equal(naira(-1050), '-₦10.50');
  assert.equal(lineTotal(2500, 33333), 83333);
  assert.equal(amountOf(2500, 'bag'), '2.5 bags');
  assert.equal(amountOf(1000, 'bag'), '1 bag');
});
