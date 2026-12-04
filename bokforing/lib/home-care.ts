// Hemtjänst enligt LOV (ren logik). Belopp i öre.
// Kommunen ersätter utförd tid upp till den beviljade – social omsorg är undantagen från moms.
// Privata tilläggstjänster (t.ex. extra städning) är momspliktiga med 25 % och kan ge RUT-avdrag: kunden betalar hälften
// av arbetskostnaden och Skatteverket resten (högst 75 000 kr per person och år).
export const ACCOUNTS = { receivable: 1510, exempt: 3004, sales: 3001, outVat: 2611, rut: 1513 } as const;
export const RUT_CAP = 7500000;

const h2 = (n: number) => Math.round(n * 100) / 100;
export const paidHours = (performed: number, granted: number) => h2(Math.min(performed, granted));
export const overHours = (performed: number, granted: number) => h2(Math.max(0, performed - granted));
export const monthAmount = (o: { performed: number; granted: number; rate: number }) => Math.round(paidHours(o.performed, o.granted) * o.rate);
export const monthLines = (amount: number) => [{ account: ACCOUNTS.receivable, amount }, { account: ACCOUNTS.exempt, amount: -amount }];
/** Andel av beviljad tid som utförts, en decimal */
export const performedPct = (performed: number, granted: number) => (granted ? Math.round(performed / granted * 1000) / 10 : 0);

/** Tilläggstjänst: amount = pris inkl. moms. RUT = halva priset, begränsat av återstående tak. */
export function extraLines(o: { amount: number; rut: boolean; rutUsed: number; bank: number }) {
  const vat = Math.round(o.amount * 20 / 100);
  const rut = o.rut ? Math.max(0, Math.min(Math.round(o.amount / 2), RUT_CAP - o.rutUsed)) : 0;
  const lines: { account: number; amount: number }[] = [{ account: o.bank, amount: o.amount - rut }];
  if (rut) lines.push({ account: ACCOUNTS.rut, amount: rut });
  lines.push({ account: ACCOUNTS.sales, amount: -(o.amount - vat) }, { account: ACCOUNTS.outVat, amount: -vat });
  return { lines, vat, rut };
}

export const activeIn = (o: { startOn: string; endOn: string | null }, month: string) => o.startOn.slice(0, 7) <= month && (!o.endOn || o.endOn.slice(0, 7) >= month);
