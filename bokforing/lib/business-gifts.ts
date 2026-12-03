// Affärsgåvor och representation: avdragsgill del av kostnaden och den ingående moms som får dras av
// Gåva till affärskontakt: avdrag och moms om värdet är högst 300 kr exkl. moms per mottagare, annars inget.
// Måltid: kostnaden är inte avdragsgill, moms dras på underlag upp till 300 kr per person.
// Annan representation (t.ex. teater, golf): avdrag och moms upp till 180 kr per person. Enklare förtäring: 60 kr per person.
export type RepKind = 'gift' | 'meal' | 'event' | 'snack';
export const REP_LABELS: Record<RepKind, string> = { gift: 'Gåva till affärskontakt', meal: 'Måltid (extern representation)', event: 'Annan representation (evenemang)', snack: 'Enklare förtäring' };
export const GIFT_MAX = 30000, MEAL_VAT_BASE = 30000, EVENT_MAX = 18000, SNACK_MAX = 6000;

export interface RepSplit { deductible: number; nonDeductible: number; vatDeductible: number; overLimit: boolean }

export function splitRepresentation(kind: RepKind, net: number, vat: number, persons: number): RepSplit {
  const p = Math.max(1, persons);
  const prop = (cap: number) => Math.min(1, (cap * p) / net);
  let deductible = 0, vatDeductible = 0, overLimit = false;
  if (kind === 'gift') {
    overLimit = net / p > GIFT_MAX;
    if (!overLimit) { deductible = net; vatDeductible = vat; }
  } else if (kind === 'meal') {
    vatDeductible = Math.round(vat * prop(MEAL_VAT_BASE));
    overLimit = net / p > MEAL_VAT_BASE;
  } else {
    const cap = kind === 'event' ? EVENT_MAX : SNACK_MAX;
    deductible = Math.min(net, cap * p); vatDeductible = Math.round(vat * prop(cap));
    overLimit = net / p > cap;
  }
  return { deductible, vatDeductible, overLimit, nonDeductible: net - deductible + (vat - vatDeductible) };
}

/** Verifikation: avdragsgill del på 6071, resten (inkl. ej avdragsgill moms) på 6072, moms på 2641 och betalning från valt konto */
export function repLines(net: number, vat: number, s: RepSplit, payAccount: number) {
  return [
    { account: 6071, amount: s.deductible },
    { account: 6072, amount: s.nonDeductible },
    { account: 2641, amount: s.vatDeductible },
    { account: payAccount, amount: -(net + vat) },
  ];
}
