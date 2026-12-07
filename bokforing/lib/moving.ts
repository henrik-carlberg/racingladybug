// Flyttfirma (ren logik). Belopp i öre.
// Flyttjänster åt privatpersoner ger RUT-avdrag (50 % av arbetskostnaden inkl. moms). Packmaterial och resor ingår inte i underlaget.
// Magasinering faktureras månadsvis med 25 % moms. Flyttskador avsätts och regleras mot försäkringen.
export const ACCOUNTS = { moving: 3145, storage: 3146, material: 3147, rut: 1513, vat25: 2611, receivable: 1510, damage: 6392, provision: 2292 } as const;
export const RUT_PCT = 50;
export const LATE_DAYS = 30;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
const vat25In = (g: number) => Math.round(g * 20 / 100);

/** RUT på arbetet: 50 % av arbetskostnaden inkl. moms, nedåt till hela kronor och högst det som finns kvar av köparens tak */
export function rutOf(labourNet: number, remaining: number) {
  const gross = labourNet + Math.round(labourNet * 25 / 100);
  return Math.max(0, Math.min(Math.floor(gross * RUT_PCT / 100 / 100) * 100, Math.floor(Math.max(0, remaining) / 100) * 100));
}
export function invoiceLines({ labour, material, travel, rut }: { labour: number; material: number; travel: number; rut: number }) {
  const net = labour + material + travel, vat = Math.round(net * 25 / 100), gross = net + vat;
  return { net, vat, gross, lines: nz([{ account: ACCOUNTS.receivable, amount: gross - rut }, { account: ACCOUNTS.rut, amount: rut }, { account: ACCOUNTS.moving, amount: -(labour + travel) },
    { account: ACCOUNTS.material, amount: -material }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
export function storageLines(gross: number) {
  const vat = vat25In(gross);
  return { vat, lines: [{ account: ACCOUNTS.receivable, amount: gross }, { account: ACCOUNTS.storage, amount: -(gross - vat) }, { account: ACCOUNTS.vat25, amount: -vat }] };
}
export const paidLines = (gross: number, bank: number): L[] => [{ account: bank, amount: gross }, { account: ACCOUNTS.receivable, amount: -gross }];
export const reserveLines = (amount: number): L[] => [{ account: ACCOUNTS.damage, amount }, { account: ACCOUNTS.provision, amount: -amount }];
/** Reglering: avsättningen löses upp, ersättningen till kunden betalas ut och försäkringen betalar in; skillnaden blir kostnad eller minskad kostnad */
export function settleLines({ reserve, paid, insurance, bank }: { reserve: number; paid: number; insurance: number; bank: number }) {
  return nz([{ account: ACCOUNTS.provision, amount: reserve }, { account: bank, amount: insurance - paid }, { account: ACCOUNTS.damage, amount: paid - insurance - reserve }]);
}
