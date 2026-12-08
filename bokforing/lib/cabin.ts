// Stuguthyrning (ren logik). Belopp i öre.
// Korttidsuthyrning av stuga är rumsuthyrning i hotellverksamhet: 12 % moms. Slutstädning och sänglinne som ingår i vistelsen
// följer login (12 %). Provision till en bokningsplattform i ett annat EU-land är ett tjänsteinköp med omvänd skattskyldighet
// (ruta 21 och 30). Depositionen är en skuld utan moms och skadeersättning ligger utanför momsens tillämpningsområde.
export const ACCOUNTS = { lodging: 3170, damage: 3171, deposit: 2485, commission: 4535, vat12: 2621, rcOut: 2614, rcIn: 2645 } as const;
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
export function stayLines(o: { rent: number; cleaning: number; deposit: number; commission: number; bank: number }) {
  const gross = o.rent + o.cleaning, vat = vat12In(gross), rc = Math.round(o.commission * 25 / 100);
  return { gross, vat, rc, payout: gross + o.deposit - o.commission, lines: nz([
    { account: o.bank, amount: gross + o.deposit - o.commission }, { account: ACCOUNTS.commission, amount: o.commission },
    { account: ACCOUNTS.rcIn, amount: rc }, { account: ACCOUNTS.rcOut, amount: -rc },
    { account: ACCOUNTS.lodging, amount: -(gross - vat) }, { account: ACCOUNTS.vat12, amount: -vat }, { account: ACCOUNTS.deposit, amount: -o.deposit },
  ]) };
}
/** Återbetalning av depositionen med avdrag för skadeersättning (ingen moms) */
export const settleLines = (deposit: number, damage: number, bank: number): L[] =>
  nz([{ account: ACCOUNTS.deposit, amount: deposit }, { account: ACCOUNTS.damage, amount: -damage }, { account: bank, amount: -(deposit - damage) }]);
