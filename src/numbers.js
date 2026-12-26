// Finds every number the trader actually said, as digits or words. A figure the
// language model proposes must trace back to this list, or the agent asks first.
const UNITS = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const SCALES = { hundred: 100, thousand: 1000, million: 1e6 };

export function tokens(text) {
  return String(text)
    .toLowerCase()
    .replace(/(\d),(?=\d{3}\b)/g, '$1')
    .replace(/[₦#]/g, ' ')
    .match(/\d+(?:\.\d+)?[km]?(?![a-z])|\d+(?:\.\d+)?|\p{L}+(?:'\p{L}+)?/gu) ?? [];
}

export function numbersIn(text) {
  const toks = tokens(text);
  const out = [];
  let total = 0, cur = null, last = '';
  const flush = () => {
    if (cur !== null || total) out.push(total + (cur ?? 0));
    total = 0; cur = null; last = '';
  };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    const digits = t.match(/^(\d+(?:\.\d+)?)([km]?)$/);
    if (digits) {
      const v = Number(digits[1]) * (digits[2] === 'k' ? 1e3 : digits[2] === 'm' ? 1e6 : 1);
      if (!(last === 'scale' && v < 1000 && total + (cur ?? 0) >= 100)) flush();
      cur = (cur ?? 0) + v;
      last = 'digits';
    } else if (t in UNITS) {
      if (last === 'unit' || last === 'digits' || (last === 'tens' && UNITS[t] > 9)) flush();
      cur = (cur ?? 0) + UNITS[t];
      last = 'unit';
    } else if (t in TENS) {
      if (last === 'unit' || last === 'digits' || last === 'tens') flush();
      cur = (cur ?? 0) + TENS[t];
      last = 'tens';
    } else if (t in SCALES) {
      if (t === 'hundred') cur = (cur ?? 1) * 100;
      else { total += (cur ?? 1) * SCALES[t]; cur = null; }
      last = 'scale';
    } else if (t === 'half') {
      if (last && last !== 'scale') cur = (cur ?? 0) + 0.5;
      else { flush(); cur = 0.5; }
      last = 'half';
    } else if (t === 'quarter') { flush(); out.push(0.25); }
    else if (t === 'dozen') { cur = (cur ?? 1) * 12; last = 'scale'; }
    else if ((t === 'and' || t === 'a') && last) {
      // "two hundred and fifty", "two and a half": carry on only if a number follows
      const next = toks[i + 1] === 'a' ? toks[i + 2] : toks[i + 1];
      const joins = next === 'half' || (last === 'scale' && (next in UNITS || next in TENS || /^\d/.test(next ?? '')));
      if (!joins) flush();
    } else flush();
  }
  flush();
  return out;
}
