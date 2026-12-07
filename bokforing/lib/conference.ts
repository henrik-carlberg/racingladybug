// Konferensanläggning (ren logik). Belopp i öre.
// Ett konferenspaket med logi innehåller logi (12 % moms) och konferens (25 % moms). Paketpriset fördelas efter delarnas värde
// (listpriser inkl. moms). Handpenningen fördelas på samma sätt och momsas när den betalas. Rum som släpps efter släppdatumet
// debiteras med en avbokningsavgift (25 %).
export const ACCOUNTS = { lodging: 3158, conference: 3159, food: 3160, drinks: 3161, cancel: 3162, deposit: 2481, vat12: 2621, vat25: 2611, receivable: 1510 } as const;
export const CANCEL_PCT = 50;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
export const vat12In = (g: number) => Math.round(g * 12 / 112);
export const vat25In = (g: number) => Math.round(g * 20 / 100);

/** Dela ett bruttobelopp på logi och konferens efter delarnas listpriser (exkl. moms) */
export function split(gross: number, lodgingNet: number, confNet: number) {
  const lw = lodgingNet * 112, cw = confNet * 125;
  const lodging = lw + cw === 0 ? 0 : Math.round(gross * lw / (lw + cw));
  const conf = gross - lodging;
  return { lodging, conf, vat12: vat12In(lodging), vat25: vat25In(conf) };
}
export function depositLines(gross: number, lodgingNet: number, confNet: number, bank: number) {
  const s = split(gross, lodgingNet, confNet);
  return { ...s, lines: nz([{ account: bank, amount: gross }, { account: ACCOUNTS.deposit, amount: -(gross - s.vat12 - s.vat25) }, { account: ACCOUNTS.vat12, amount: -s.vat12 }, { account: ACCOUNTS.vat25, amount: -s.vat25 }]) };
}
/** Avbokningsavgift för rum som släpps efter släppdatumet */
export const cancelFee = (unused: number, packageGross: number) => Math.max(0, unused) * Math.round(packageGross * CANCEL_PCT / 100);

export function invoiceLines(o: { guests: number; packageGross: number; lodgingNet: number; confNet: number; food: number; drinks: number; fee: number; deposit: number; depVat12: number; depVat25: number }) {
  const pkg = split(o.guests * o.packageGross, o.lodgingNet, o.confNet);
  const fv = vat12In(o.food), dv = vat25In(o.drinks), cv = vat25In(o.fee);
  const total = o.guests * o.packageGross + o.food + o.drinks + o.fee;
  const vat12 = pkg.vat12 + fv, vat25 = pkg.vat25 + dv + cv;
  const lines = nz([
    { account: ACCOUNTS.receivable, amount: total - o.deposit },
    { account: ACCOUNTS.deposit, amount: o.deposit - o.depVat12 - o.depVat25 },
    { account: ACCOUNTS.lodging, amount: -(pkg.lodging - pkg.vat12) }, { account: ACCOUNTS.conference, amount: -(pkg.conf - pkg.vat25) },
    { account: ACCOUNTS.food, amount: -(o.food - fv) }, { account: ACCOUNTS.drinks, amount: -(o.drinks - dv) }, { account: ACCOUNTS.cancel, amount: -(o.fee - cv) },
    { account: ACCOUNTS.vat12, amount: -(vat12 - o.depVat12) }, { account: ACCOUNTS.vat25, amount: -(vat25 - o.depVat25) },
  ]);
  return { total, due: total - o.deposit, vat12, vat25, lines };
}
