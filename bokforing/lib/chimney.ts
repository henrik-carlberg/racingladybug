// Sotning och brandskyddskontroll (ren logik). Belopp i öre.
// Sotning och brandskyddskontroll debiteras enligt kommunens taxa med 25 % moms. Brandskyddskontroll görs med en frist på
// 2, 4 eller 8 år beroende på anläggningen. Reparation av skorsten hos privatperson ger ROT-avdrag (30 % av arbetet inkl. moms).
export const ACCOUNTS = { sweep: 3182, inspection: 3183, labour: 3184, material: 3185, rot: 1513, vat25: 2611, receivable: 1510 } as const;
export const INTERVALS = [2, 4, 8] as const;
export const JOBS = { sweep: 'Sotning', inspection: 'Brandskyddskontroll', repair: 'Reparation' } as const;
export type Job = keyof typeof JOBS;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);

export function nextDue(last: string | null, years: number) {
  if (!last) return null;
  const [y, m, d] = last.split('-').map(Number);
  const dt = new Date(Date.UTC(y + years, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) dt.setUTCDate(0); // 29 februari
  return dt.toISOString().slice(0, 10);
}
export const overdue = (last: string | null, years: number, today: string) => { const n = nextDue(last, years); return n == null || n < today; };

/** Taxeärende: sotning eller brandskyddskontroll, 25 % moms */
export function feeLines(job: 'sweep' | 'inspection', net: number) {
  const vat = Math.round(net * 25 / 100);
  return { net, vat, rot: 0, gross: net + vat, lines: nz([{ account: ACCOUNTS.receivable, amount: net + vat }, { account: ACCOUNTS[job], amount: -net }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
/** Reparation: arbete och material, ROT för privatperson begränsat av kvarvarande utrymme (rotCap, öre) */
export function repairLines(labour: number, material: number, privateBuyer: boolean, rotCap: number) {
  const net = labour + material, vat = Math.round(net * 25 / 100), labourGross = labour + Math.round(labour * 25 / 100);
  const rot = privateBuyer ? Math.min(Math.floor(labourGross * 30 / 100 / 100) * 100, Math.max(0, Math.floor(rotCap / 100) * 100)) : 0;
  return { net, vat, rot, gross: net + vat, lines: nz([{ account: ACCOUNTS.receivable, amount: net + vat - rot }, { account: ACCOUNTS.rot, amount: rot },
    { account: ACCOUNTS.labour, amount: -labour }, { account: ACCOUNTS.material, amount: -material }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
