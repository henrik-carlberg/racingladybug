// Däckhotell (ren logik). Belopp i öre, mönsterdjup i millimeter.
// Förvaring per säsong faktureras i förskott (25 % moms) och intäktsförs dag för dag över säsongen. Hjulskiften och nya däck
// faktureras med 25 % moms. Däck under rekommenderat mönsterdjup flaggas för byte.
export const ACCOUNTS = { storage: 3205, change: 3206, tyres: 3207, prepaid: 2493, vat25: 2611, receivable: 1510 } as const;
export const KINDS = { winter: 'Vinterdäck', summer: 'Sommardäck' } as const;
export type Kind = keyof typeof KINDS;
/** Rekommenderat minsta mönsterdjup: vinterdäck 4 mm, sommardäck 3 mm (lagkrav 3 resp. 1,6 mm) */
export const MIN_TREAD: Record<Kind, number> = { winter: 4, summer: 3 };

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
const vatOf = (net: number) => Math.round(net * 25 / 100);

export const needsReplacing = (kind: Kind, tread: number | null) => tread != null && tread < MIN_TREAD[kind];
export function storageInvoiceLines(net: number) {
  const vat = vatOf(net);
  return { vat, gross: net + vat, lines: nz([{ account: ACCOUNTS.receivable, amount: net + vat }, { account: ACCOUNTS.prepaid, amount: -net }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
export function changeLines(changeNet: number, tyresNet: number) {
  const vat = vatOf(changeNet + tyresNet);
  return { vat, gross: changeNet + tyresNet + vat, lines: nz([{ account: ACCOUNTS.receivable, amount: changeNet + tyresNet + vat }, { account: ACCOUNTS.change, amount: -changeNet },
    { account: ACCOUNTS.tyres, amount: -tyresNet }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
const days = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
/** Intäkt som ska vara förd vid datumet: linjärt per dag över säsongen, hela beloppet när den är slut */
export function earned(net: number, from: string, to: string, on: string) {
  const total = days(from, to) + 1;
  if (on >= to) return net; if (on < from) return 0;
  return Math.floor(net * (days(from, on) + 1) / total);
}
export const recognitionLines = (amount: number): L[] => nz([{ account: ACCOUNTS.prepaid, amount }, { account: ACCOUNTS.storage, amount: -amount }]);
/** Skiftesperioderna: hösten 1 okt–15 dec (till vinterdäck) och våren 15 mars–31 maj (till sommardäck) */
export function changeWindow(on: string): { kind: Kind; from: string } | null {
  const y = on.slice(0, 4), md = on.slice(5);
  if (md >= '10-01' && md <= '12-15') return { kind: 'winter', from: `${y}-10-01` };
  if (md >= '03-15' && md <= '05-31') return { kind: 'summer', from: `${y}-03-15` };
  return null;
}
export function parseTread(s: string) { if (!s) return null; const v = Number(String(s).replace(',', '.')); return Number.isFinite(v) && v >= 0 && v <= 20 ? Math.round(v * 10) / 10 : NaN; }
