// Plantskola och handelsträdgård (ren logik). Belopp i öre.
// En odlingsomgång (parti) samlar sina kostnader på pågående odling (1454) och värderas till tillverkningskostnad. Svinn (frost, sjukdom)
// skrivs av med partiets genomsnittskostnad per planta. Förbeställningar tas emot med förskott (moms vid betalningen, nettot som skuld 2496) och levereras med 25 % moms;
// kostnaden för sålda plantor tas från partiet. Plantering hos privatkund ger RUT-avdrag på arbetet (50 %, fordran 1513).
export const ACCOUNTS = { plants: 3223, planting: 3224, wip: 1454, waste: 4034, cogs: 4035, deposit: 2496, rut: 1513, vat25: 2611, inVat: 2641, receivable: 1510 } as const;
export const RUT_PCT = 50;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
export const vat25In = (g: number) => Math.round(g * 20 / 100);

export function costLines(gross: number, rate: number, bank: number) {
  const vat = Math.round(gross * rate / (100 + rate));
  return { vat, lines: nz([{ account: ACCOUNTS.wip, amount: gross - vat }, { account: ACCOUNTS.inVat, amount: vat }, { account: bank, amount: -gross }]) };
}
/** Kostnad för `qty` plantor ur ett parti med `left` plantor kvar och `value` kvar i värde; sista plantorna tar resten */
export const lotCost = (value: number, left: number, qty: number) => (qty >= left ? value : Math.round(value * qty / left));
export const wasteLines = (cost: number): L[] => nz([{ account: ACCOUNTS.waste, amount: cost }, { account: ACCOUNTS.wip, amount: -cost }]);
/** Förskott: momsen redovisas när betalningen tas emot, nettot är en skuld till kunden */
export const depositLines = (amount: number, bank: number): L[] => { const v = vat25In(amount); return nz([{ account: bank, amount }, { account: ACCOUNTS.deposit, amount: -(amount - v) }, { account: ACCOUNTS.vat25, amount: -v }]); };
/** Leverans: brutto med 25 % moms, förskottet avräknas och resten faktureras */
export function deliveryLines(gross: number, deposit: number, cogs: number) {
  if (deposit > gross) throw new Error('Förskottet är större än priset');
  const vat = vat25In(gross), dv = vat25In(deposit);
  return { vat, due: gross - deposit, lines: nz([{ account: ACCOUNTS.receivable, amount: gross - deposit }, { account: ACCOUNTS.deposit, amount: deposit - dv }, { account: ACCOUNTS.plants, amount: -(gross - vat) },
    { account: ACCOUNTS.vat25, amount: -(vat - dv) }, { account: ACCOUNTS.cogs, amount: cogs }, { account: ACCOUNTS.wip, amount: -cogs }]) };
}
/** Plantering: arbete och plantor inklusive moms; RUT på arbetet för privatkund inom det som återstår av köparens tak */
export const rutFor = (labour: number, remaining: number) => Math.max(0, Math.min(Math.round(labour * RUT_PCT / 100), remaining));
export function plantingLines({ labour, plants, rut, cogs }: { labour: number; plants: number; rut: number; cogs: number }) {
  const lv = vat25In(labour), pv = vat25In(plants), gross = labour + plants;
  return { vat: lv + pv, customer: gross - rut, lines: nz([{ account: ACCOUNTS.receivable, amount: gross - rut }, { account: ACCOUNTS.rut, amount: rut }, { account: ACCOUNTS.planting, amount: -(labour - lv) },
    { account: ACCOUNTS.plants, amount: -(plants - pv) }, { account: ACCOUNTS.vat25, amount: -(lv + pv) }, { account: ACCOUNTS.cogs, amount: cogs }, { account: ACCOUNTS.wip, amount: -cogs }]) };
}
export const svinnPct = (wasted: number, started: number) => (started > 0 ? Math.round(wasted / started * 1000) / 10 : 0);
