// Coworking och kontorshotell (ren logik). Belopp i öre.
// Medlemskap, skrivbordsplatser och mötesrum är tjänster med 25 % moms. Uthyrning av ett eget kontorsrum är momsfri
// fastighetsuthyrning, utom när hyresvärden har frivillig skattskyldighet för lokalen – det kräver att hyresgästen
// använder lokalen i momspliktig verksamhet. Ingående moms på gemensamma kostnader dras av med den momspliktiga andelen
// av omsättningen.
export const KINDS = { desk: 'Skrivbordsplats eller medlemskap', office: 'Eget kontorsrum' } as const;
export type Kind = keyof typeof KINDS;
export const ACCOUNTS = { desk: 3178, officeTaxed: 3179, officeExempt: 3180, meeting: 3181, vat25: 2611, receivable: 1510, cost: 5090, inVat: 2641 } as const;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);

export function rentOf(kind: Kind, voluntary: boolean, net: number) {
  const account = kind === 'desk' ? ACCOUNTS.desk : voluntary ? ACCOUNTS.officeTaxed : ACCOUNTS.officeExempt;
  const vat = account === ACCOUNTS.officeExempt ? 0 : Math.round(net * 25 / 100);
  return { account, net, vat, lines: nz([{ account: ACCOUNTS.receivable, amount: net + vat }, { account, amount: -net }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
export function meetingLines(hours: number, rate: number) {
  const net = Math.round(hours * rate), vat = Math.round(net * 25 / 100);
  return { net, vat, lines: nz([{ account: ACCOUNTS.receivable, amount: net + vat }, { account: ACCOUNTS.meeting, amount: -net }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
/** Avdragsgill andel (procent med en decimal) av ingående moms på gemensamma kostnader */
export const taxedShare = (taxed: number, total: number) => (total <= 0 ? 0 : Math.round(taxed * 1000 / total) / 10);
export function costLines(net: number, vat: number, taxed: number, total: number, bank: number) {
  const ded = total <= 0 ? 0 : Math.round(vat * taxed / total);
  return { deductible: ded, lines: nz([{ account: ACCOUNTS.cost, amount: net + vat - ded }, { account: ACCOUNTS.inVat, amount: ded }, { account: bank, amount: -(net + vat) }]) };
}
/** "1,5" timmar → 1.5 */
export function parseHours(s: string) { const v = Number(String(s).replace(',', '.')); return Number.isFinite(v) && v > 0 && v <= 24 ? Math.round(v * 4) / 4 : null; }
