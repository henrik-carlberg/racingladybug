// Bowlinghall (ren logik). Belopp i öre.
// Banhyra är tillträde till idrottsutövning med 6 % moms, mat och dryck 12 % (alkohol 25 %) och skohyra och varor 25 %. Ett kalaspaket per barn
// fördelas på bowling, mat och kalaspåse efter delarnas listpriser. Seriespel faktureras per lag och säsong i förskott och intäktsförs
// jämnt per månad över säsongen (2492).
export const ACCOUNTS = { lanes: 3226, food: 3227, shop: 3228, league: 3229, deferred: 2492, vat6: 2631, vat12: 2621, vat25: 2611, receivable: 1510 } as const;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
export const vat6In = (g: number) => Math.round(g * 6 / 106);
export const vat12In = (g: number) => Math.round(g * 12 / 112);
export const vat25In = (g: number) => Math.round(g * 20 / 100);

/** Banhyra: banor × timmar × pris per bantimme (inkl. moms) */
export const laneGross = (lanes: number, hours: number, rate: number) => Math.round(lanes * hours * rate);
export function visitLines({ lanes, food, shop, bank }: { lanes: number; food: number; shop: number; bank: number }) {
  const a = vat6In(lanes), f = vat12In(food), s = vat25In(shop);
  return { vat: a + f + s, lines: nz([{ account: bank, amount: lanes + food + shop }, { account: ACCOUNTS.lanes, amount: -(lanes - a) }, { account: ACCOUNTS.food, amount: -(food - f) },
    { account: ACCOUNTS.shop, amount: -(shop - s) }, { account: ACCOUNTS.vat6, amount: -a }, { account: ACCOUNTS.vat12, amount: -f }, { account: ACCOUNTS.vat25, amount: -s }]) };
}
/** Kalaspaket: bruttopriset fördelas efter listpriserna (inkl. moms) för bowling, mat och kalaspåse */
export function partySplit(gross: number, lanesList: number, foodList: number, bagList: number) {
  const w = lanesList + foodList + bagList;
  if (w <= 0) return { lanes: gross, food: 0, shop: 0 };
  const lanes = Math.round(gross * lanesList / w), food = Math.round(gross * foodList / w);
  return { lanes, food, shop: gross - lanes - food };
}
/** Seriespel: lagavgift × lag, 6 % moms, nettot som förutbetald intäkt */
export function leagueLines(fee: number, teams: number) {
  const gross = fee * teams, vat = vat6In(gross);
  return { gross, vat, net: gross - vat, lines: nz([{ account: ACCOUNTS.receivable, amount: gross }, { account: ACCOUNTS.deferred, amount: -(gross - vat) }, { account: ACCOUNTS.vat6, amount: -vat }]) };
}
/** Månader i säsongen (första till sista månaden, båda inräknade) */
export const seasonMonths = (start: string, end: string) => { const [sy, sm] = start.split('-').map(Number), [ey, em] = end.split('-').map(Number); return (ey - sy) * 12 + (em - sm) + 1; };
/** Intjänat t.o.m. månaden `month` (YYYY-MM): jämnt per månad, hela beloppet efter sista månaden */
export function earnedThrough(net: number, start: string, end: string, month: string) {
  const total = seasonMonths(start, end); if (total <= 0) return 0;
  const done = Math.min(total, Math.max(0, seasonMonths(start, month + '-01')));
  return done >= total ? net : Math.round(net * done / total);
}
export const recognizeLines = (amount: number): L[] => nz([{ account: ACCOUNTS.deferred, amount }, { account: ACCOUNTS.league, amount: -amount }]);
/** Föregående månad (YYYY-MM) */
export const prevMonth = (iso: string) => { const [y, m] = iso.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };
