// Marina och båtplatser (ren logik). Belopp i öre.
// Uthyrning av båtplats och vinterförvaring är momspliktig med 25 % – undantaget för upplåtelse av fastighet gäller inte.
// Säsongsavgiften faktureras i förväg och intäktsförs över säsongen. Depositioner (nyckel, el) är skulder.
export type Kind = 'summer' | 'winter';
export const KIND_LABELS: Record<Kind, string> = { summer: 'Sommarplats (maj–sep)', winter: 'Vinterförvaring (okt–apr)' };
export const ACCOUNTS = { receivable: 1510, income: 3047, deferred: 2972, outVat: 2611, deposit: 2881 } as const;
export const UNPAID_WARN_DAYS = 30;

/** Säsongens månader som [år, månad] */
export function seasonMonths(kind: Kind, year: number): [number, number][] {
  if (kind === 'summer') return [5, 6, 7, 8, 9].map((m) => [year, m]);
  return [[year, 10], [year, 11], [year, 12], [year + 1, 1], [year + 1, 2], [year + 1, 3], [year + 1, 4]];
}
export const seasonStart = (kind: Kind, year: number) => (kind === 'summer' ? `${year}-05-01` : `${year}-10-01`);
export const seasonEnd = (kind: Kind, year: number) => (kind === 'summer' ? `${year}-09-30` : `${year + 1}-04-30`);
const monthEnd = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;

/** Intäkt som hör till avslutade säsongsmånader per datum */
export function earnedBy(o: { kind: Kind; season: number; net: number; date: string }) {
  const months = seasonMonths(o.kind, o.season);
  const done = months.filter(([y, m]) => monthEnd(y, m) <= o.date).length;
  return Math.round(o.net * done / months.length);
}

export function invoiceLines(o: { net: number; deposit: number }) {
  const vat = Math.round(o.net * 25 / 100);
  const lines: { account: number; amount: number }[] = [{ account: ACCOUNTS.receivable, amount: o.net + vat + o.deposit }, { account: ACCOUNTS.outVat, amount: -vat }, { account: ACCOUNTS.deferred, amount: -o.net }];
  if (o.deposit) lines.push({ account: ACCOUNTS.deposit, amount: -o.deposit });
  return { vat, total: o.net + vat + o.deposit, lines };
}
export const periodizeLines = (amount: number) => [{ account: ACCOUNTS.deferred, amount }, { account: ACCOUNTS.income, amount: -amount }];
export const paidLines = (total: number, bank: number) => [{ account: bank, amount: total }, { account: ACCOUNTS.receivable, amount: -total }];
export const depositReturnLines = (deposit: number, bank: number) => [{ account: ACCOUNTS.deposit, amount: deposit }, { account: bank, amount: -deposit }];
/** Köavgift inkl. moms bokförs direkt som intäkt */
export function queueLines(amount: number, bank: number) {
  const vat = Math.round(amount * 20 / 100);
  return { vat, lines: [{ account: bank, amount }, { account: ACCOUNTS.income, amount: -(amount - vat) }, { account: ACCOUNTS.outVat, amount: -vat }] };
}
