// Spelstudio (ren logik). Belopp i öre.
// Egna utvecklingsutgifter får bara aktiveras av företag som tillämpar K3 (K2 förbjuder det). Ett aktiebolag för då över samma belopp
// från fritt eget kapital till fond för utvecklingsutgifter (2089), och fonden löses upp i takt med avskrivningarna.
// Utbetalningar från plattformar (Steam, App Store m.fl.) är försäljning av tjänst till plattformen och bokas till kursen vid utbetalningen.
export const ACCOUNTS = { asset: 1013, accAmort: 1018, capitalized: 3800, amort: 7810, reserve: 2089, retained: 2091, platform: 3153 } as const;
export const UNRELEASED_WARN_MONTHS = 24;
export const DEFAULT_LIFE_MONTHS = 36;

type L = { account: number; amount: number };

export function capitalizeLines(amount: number, ab: boolean): L[] {
  const l: L[] = [{ account: ACCOUNTS.asset, amount }, { account: ACCOUNTS.capitalized, amount: -amount }];
  if (ab) l.push({ account: ACCOUNTS.retained, amount }, { account: ACCOUNTS.reserve, amount: -amount });
  return l;
}
/** Månadens avskrivning: jämnt över nyttjandeperioden, sista månaden tar resten */
export function monthlyAmort(cost: number, life: number, done: number, monthsDone: number) {
  if (done >= cost || life <= 0) return 0;
  if (monthsDone + 1 >= life) return cost - done;
  return Math.min(Math.round(cost / life), cost - done);
}
/** fund: hur mycket av fonden för utvecklingsutgifter som löses upp (bara den del som avsattes när bolaget var aktiebolag) */
export function amortLines(amount: number, fund: number): L[] {
  const l: L[] = [{ account: ACCOUNTS.amort, amount }, { account: ACCOUNTS.accAmort, amount: -amount }];
  if (fund > 0) l.push({ account: ACCOUNTS.reserve, amount: fund }, { account: ACCOUNTS.retained, amount: -fund });
  return l;
}
/** Fondens andel av månadens avskrivning, i proportion till aktiverat belopp med fondavsättning */
export const fundShare = (amount: number, cost: number, fundCost: number) => (cost <= 0 ? 0 : Math.min(amount, Math.round(amount * fundCost / cost)));
/** "10,9123" → 10.9123 kronor per valutaenhet */
export function parseRate(s: string): number | null {
  const v = Number(String(s).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(v) && v > 0 && v < 10000 ? Math.round(v * 10000) / 10000 : null;
}
/** Utbetalning i valuta (ören i valutan) till kronor */
export const toSek = (foreign: number, rate: number) => Math.round(foreign * rate);
export const payoutLines = (sek: number, bank: number): L[] => [{ account: bank, amount: sek }, { account: ACCOUNTS.platform, amount: -sek }];
/** Hela månader mellan två datum */
export function monthsBetween(from: string, to: string) {
  const [fy, fm, fd] = from.split('-').map(Number), [ty, tm, td] = to.split('-').map(Number);
  return (ty - fy) * 12 + (tm - fm) - (td < fd ? 1 : 0);
}
