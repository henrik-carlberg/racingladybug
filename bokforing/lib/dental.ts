// Tandvård (ren logik). Belopp i öre.
// Tandvård är undantagen från moms. Statligt tandvårdsstöd (ATB och högkostnadsskydd) dras av på patientens räkning och
// begärs från Försäkringskassan, som betalar i efterhand – till dess är stödet en fordran.
// Frisktandvård är ett abonnemang som betalas i förskott och intäktsförs med en lika stor del per månad.
export const ACCOUNTS = { treatment: 3082, frisk: 3083, fkReceivable: 1525, friskAdvance: 2886 } as const;
export const FK_LATE_DAYS = 30;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);

export function treatmentLines({ fee, subsidy, bank }: { fee: number; subsidy: number; bank: number }) {
  const patient = fee - subsidy;
  return { patient, lines: nz([{ account: bank, amount: patient }, { account: ACCOUNTS.fkReceivable, amount: subsidy }, { account: ACCOUNTS.treatment, amount: -fee }]) };
}
export const fkPaidLines = (amount: number, bank: number): L[] => [{ account: bank, amount }, { account: ACCOUNTS.fkReceivable, amount: -amount }];
export const friskSaleLines = (total: number, bank: number): L[] => [{ account: bank, amount: total }, { account: ACCOUNTS.friskAdvance, amount: -total }];
/** Månad i (0-baserad) av months – avrundningen jämnas ut så att summan blir exakt total */
export const slice = (total: number, months: number, i: number) => Math.round(total * (i + 1) / months) - Math.round(total * i / months);
export const friskRecognizeLines = (amount: number): L[] => [{ account: ACCOUNTS.friskAdvance, amount }, { account: ACCOUNTS.frisk, amount: -amount }];
/** Sista dagen i abonnemangsmånad i (startdatum + i månader, minus en dag efter hel månad) */
export function periodEnd(start: string, i: number) {
  const [y, m, d] = start.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + i + 1, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  // Klampas dagen (t.ex. start 31 jan) är månadens sista dag själva slutdagen; annars dagen före årsdagen
  if (d > last) { t.setUTCDate(last); } else { t.setUTCDate(d); t.setUTCDate(t.getUTCDate() - 1); }
  return t.toISOString().slice(0, 10);
}
