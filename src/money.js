// Money is whole kobo, quantities are whole thousandths. No floats reach the ledger.
export const toKobo = (naira) => Math.round(Number(naira) * 100);
export const toMilli = (qty) => Math.round(Number(qty) * 1000);
export const lineTotal = (qtyMilli, unitKobo) => Math.round((qtyMilli * unitKobo) / 1000);

export function naira(kobo) {
  const sign = kobo < 0 ? '-' : '';
  const abs = Math.abs(kobo);
  const whole = Math.floor(abs / 100).toLocaleString('en-US');
  const rest = abs % 100;
  return `${sign}₦${whole}${rest ? '.' + String(rest).padStart(2, '0') : ''}`;
}

export function amountOf(qtyMilli, unit) {
  const n = String(Number((qtyMilli / 1000).toFixed(3)));
  if (!unit) return n;
  return `${n} ${Math.abs(qtyMilli) > 1000 || qtyMilli === 0 ? plural(unit) : unit}`;
}

const plural = (u) => (/(s|x|ch|sh)$/.test(u) ? (u.endsWith('s') ? u : u + 'es') : u + 's');
export const title = (s) => String(s).replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase());
