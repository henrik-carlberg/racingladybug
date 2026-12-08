// Stuguthyrning (ren logik). Belopp i öre.
// Korttidsuthyrning av stuga är rumsuthyrning i hotellverksamhet: 12 % moms. Slutstädning och sänglinne som ingår i vistelsen
// följer login (12 %). Provision till en bokningsplattform i ett annat EU-land är ett tjänsteinköp med omvänd skattskyldighet
// (ruta 21 och 30). Depositionen är en skuld utan moms och skadeersättning ligger utanför momsens tillämpningsområde.
export const ACCOUNTS = { lodging: 3170, damage: 3171, deposit: 2485, commission: 4535, commissionSe: 6062, vat12: 2621, rcOut: 2614, rcIn: 2645, inVat: 2641 } as const;
export const PLATFORMS = { eu: 'Plattform i annat EU-land (omvänd moms)', se: 'Svensk plattform (25 % moms på fakturan)' } as const;
export type PlatformKind = keyof typeof PLATFORMS;
export const DEPOSIT_DAYS = 14;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
export const vat12In = (g: number) => Math.round(g * 12 / 112);
const DAY = 86400000;
const t = (d: string) => Date.parse(d + 'T00:00:00Z');

export const nights = (arrival: string, departure: string) => Math.round((t(departure) - t(arrival)) / DAY);
/** Antal nätter av vistelsen som infaller i månaden (YYYY-MM) */
export function nightsInMonth(arrival: string, departure: string, month: string) {
  const [y, m] = month.split('-').map(Number);
  const from = Date.UTC(y, m - 1, 1), to = Date.UTC(y, m, 1);
  return Math.max(0, Math.round((Math.min(t(departure), to) - Math.max(t(arrival), from)) / DAY));
}
export const daysInMonth = (month: string) => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
export const occupancy = (booked: number, month: string) => Math.round(booked * 1000 / daysInMonth(month)) / 10;

/** Betalning av vistelse: hyra och städning (12 %), deposition som skuld, plattformens provision med omvänd moms */
export function stayLines(o: { rent: number; cleaning: number; deposit: number; commission: number; bank: number; platform?: PlatformKind }) {
  const gross = o.rent + o.cleaning, vat = vat12In(gross), v = Math.round(o.commission * 25 / 100);
  if (o.platform === 'se') return { gross, vat, rc: 0, inVat: v, payout: gross + o.deposit - o.commission - v, lines: nz([
    { account: o.bank, amount: gross + o.deposit - o.commission - v }, { account: ACCOUNTS.commissionSe, amount: o.commission }, { account: ACCOUNTS.inVat, amount: v },
    { account: ACCOUNTS.lodging, amount: -(gross - vat) }, { account: ACCOUNTS.vat12, amount: -vat }, { account: ACCOUNTS.deposit, amount: -o.deposit },
  ]) };
  const rc = v;
  return { gross, vat, rc, inVat: 0, payout: gross + o.deposit - o.commission, lines: nz([
    { account: o.bank, amount: gross + o.deposit - o.commission }, { account: ACCOUNTS.commission, amount: o.commission },
    { account: ACCOUNTS.rcIn, amount: rc }, { account: ACCOUNTS.rcOut, amount: -rc },
    { account: ACCOUNTS.lodging, amount: -(gross - vat) }, { account: ACCOUNTS.vat12, amount: -vat }, { account: ACCOUNTS.deposit, amount: -o.deposit },
  ]) };
}
/** Återbetalning av depositionen med avdrag för skadeersättning (ingen moms) */
export const settleLines = (deposit: number, damage: number, bank: number): L[] =>
  nz([{ account: ACCOUNTS.deposit, amount: deposit }, { account: ACCOUNTS.damage, amount: -damage }, { account: bank, amount: -(deposit - damage) }]);
