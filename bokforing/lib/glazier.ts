// Glasmästeri (ren logik). Belopp i öre.
// Glasbyte faktureras med 25 % moms. Vid försäkringsärenden betalar kunden självrisken och försäkringsbolaget resten, som
// bokas som en egen fordran. ROT ges för arbete i privatpersons bostad när kunden själv betalar (inte försäkringsärenden).
export const ACCOUNTS = { labour: 3189, material: 3190, insurer: 1512, rot: 1513, vat25: 2611, receivable: 1510 } as const;
export const INSURER_DAYS = 30;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);

export function invoiceLines(o: { labour: number; material: number; privateBuyer: boolean; insured: boolean; deductible: number; rotCap: number }) {
  const net = o.labour + o.material, vat = Math.round(net * 25 / 100), gross = net + vat, labourGross = o.labour + Math.round(o.labour * 25 / 100);
  const rot = o.privateBuyer && !o.insured ? Math.min(Math.floor(labourGross * 30 / 100 / 100) * 100, Math.max(0, Math.floor(o.rotCap / 100) * 100)) : 0;
  const customer = o.insured ? Math.min(o.deductible, gross) : gross - rot;
  const insurer = o.insured ? gross - customer : 0;
  return { net, vat, gross, rot, customer, insurer, lines: nz([{ account: ACCOUNTS.receivable, amount: customer }, { account: ACCOUNTS.insurer, amount: insurer }, { account: ACCOUNTS.rot, amount: rot },
    { account: ACCOUNTS.labour, amount: -o.labour }, { account: ACCOUNTS.material, amount: -o.material }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
export const insurerPaidLines = (amount: number, bank: number): L[] => [{ account: bank, amount }, { account: ACCOUNTS.insurer, amount: -amount }];
