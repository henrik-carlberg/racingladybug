// Låssmed (ren logik). Belopp i öre.
// Utryckning och öppning (t.ex. utelåst) har 25 % moms utan ROT. Byte och installation av lås i en privatpersons bostad är
// ROT-arbete: 30 % av arbetet inkl. moms. Tillägg för kväll, natt och helg läggs på arbetskostnaden.
export const KINDS = { lockout: 'Öppning/utryckning', install: 'Byte eller installation av lås', other: 'Övrigt arbete' } as const;
export type Kind = keyof typeof KINDS;
export const SURCHARGES = { 0: 'Dagtid', 50: 'Kväll (+50 %)', 100: 'Natt eller helg (+100 %)' } as const;
export const ACCOUNTS = { callout: 3186, install: 3187, material: 3188, rot: 1513, vat25: 2611, receivable: 1510 } as const;
export const INVOICE_DAYS = 7;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);

export const labourOf = (hours: number, rate: number, surchargePct: number) => Math.round(hours * rate * (100 + surchargePct) / 100);
export function invoiceLines(o: { kind: Kind; labour: number; material: number; privateBuyer: boolean; rotCap: number }) {
  const net = o.labour + o.material, vat = Math.round(net * 25 / 100), labourGross = o.labour + Math.round(o.labour * 25 / 100);
  const eligible = o.kind === 'install' && o.privateBuyer;
  const rot = eligible ? Math.min(Math.floor(labourGross * 30 / 100 / 100) * 100, Math.max(0, Math.floor(o.rotCap / 100) * 100)) : 0;
  return { net, vat, rot, gross: net + vat, lines: nz([{ account: ACCOUNTS.receivable, amount: net + vat - rot }, { account: ACCOUNTS.rot, amount: rot },
    { account: o.kind === 'install' ? ACCOUNTS.install : ACCOUNTS.callout, amount: -o.labour }, { account: ACCOUNTS.material, amount: -o.material }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
/** Endast systemets behöriga beställare får beställa nya nycklar */
export const authorized = (signatory: string, given: string) => signatory.trim().toLocaleLowerCase('sv') === given.trim().toLocaleLowerCase('sv') && given.trim() !== '';
