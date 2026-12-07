// Åkeri (ren logik). Belopp i öre.
// Körningar faktureras samlat per kund och månad med 25 % moms: frakt, bränsletillägg i procent av frakten och vidarefakturerade vägavgifter.
// Kostnader (drivmedel, underhåll och däck, övrigt) bokförs per lastbil så att lönsamheten kan följas per bil.
// Skador på transporterat gods reserveras som avsättning när de anmäls och regleras när ersättningen betalas.
export const ACCOUNTS = { freight: 3122, surcharge: 3123, tolls: 3124, vat: 2611, receivable: 1510, fuel: 5641, maintenance: 5642, other: 5649, inVat: 2641, damage: 6391, provision: 2291 } as const;
export type CostKind = 'fuel' | 'maintenance' | 'other';

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);

export const surchargeOf = (freight: number, pct: number) => Math.round(freight * pct / 100);
export function invoiceLines({ freight, surcharge, tolls }: { freight: number; surcharge: number; tolls: number }) {
  const net = freight + surcharge + tolls, vat = Math.round(net * 25 / 100);
  return { net, vat, lines: nz([{ account: ACCOUNTS.receivable, amount: net + vat }, { account: ACCOUNTS.freight, amount: -freight }, { account: ACCOUNTS.surcharge, amount: -surcharge }, { account: ACCOUNTS.tolls, amount: -tolls }, { account: ACCOUNTS.vat, amount: -vat }]) };
}
export function costLines(kind: CostKind, gross: number, bank: number) {
  const vat = Math.round(gross * 20 / 100);
  return { vat, net: gross - vat, lines: [{ account: ACCOUNTS[kind], amount: gross - vat }, { account: ACCOUNTS.inVat, amount: vat }, { account: bank, amount: -gross }] };
}
export const reserveLines = (amount: number): L[] => [{ account: ACCOUNTS.damage, amount }, { account: ACCOUNTS.provision, amount: -amount }];
/** Reglering: avsättningen löses upp, utbetalningen görs och skillnaden blir kostnad (eller återförs) */
export const settleDamageLines = ({ reserve, paid, bank }: { reserve: number; paid: number; bank: number }): L[] =>
  nz([{ account: ACCOUNTS.provision, amount: reserve }, { account: bank, amount: -paid }, { account: ACCOUNTS.damage, amount: paid - reserve }]);
