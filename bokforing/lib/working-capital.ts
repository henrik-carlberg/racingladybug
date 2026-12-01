// Rörelsekapital: kundkreditdagar, lagerdagar, leverantörskreditdagar och kassacykel. Belopp i öre.
export const VAT_FACTOR = 1.25; // kund- och leverantörsskulder innehåller moms, omsättning och inköp gör det inte
export type Point = { month: string; receivables: number; inventory: number; payables: number; revenue12: number; cogs12: number; purchases12: number };
const r1 = (x: number) => Math.round(x * 10) / 10;

export function metrics(p: Point) {
  const dso = p.revenue12 > 0 ? r1(p.receivables / (p.revenue12 * VAT_FACTOR) * 365) : null;
  const dio = p.cogs12 > 0 ? r1(p.inventory / p.cogs12 * 365) : null;
  const dpo = p.purchases12 > 0 ? r1(p.payables / (p.purchases12 * VAT_FACTOR) * 365) : null;
  const ccc = dso == null && dio == null && dpo == null ? null : r1((dso ?? 0) + (dio ?? 0) - (dpo ?? 0));
  return { ...p, dso, dio, dpo, ccc, tied: p.receivables + p.inventory - p.payables };
}

/** Kapital som frigörs om kundkrediten och lagret kortas och leverantörskrediten förlängs med ett antal dagar */
export function release(p: Point, days: { dso: number; dio: number; dpo: number }) {
  const dso = Math.round(p.revenue12 * VAT_FACTOR / 365 * days.dso);
  const dio = Math.round(p.cogs12 / 365 * days.dio);
  const dpo = Math.round(p.purchases12 * VAT_FACTOR / 365 * days.dpo);
  return { dso, dio, dpo, total: dso + dio + dpo };
}
