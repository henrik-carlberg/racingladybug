// Arkitektkontor (ren logik). Belopp i öre.
// Uppdrag delas i faser med fast arvode eller löpande räkning. Fasta faser intäktsförs i takt med upparbetningen (successiv vinstavräkning)
// där färdiggrad = rapporterade timmar / budgeterade timmar (högst 100 %, 100 % när fasen är klar). Fakturor på fasta faser minskar pågående uppdrag.
export const ACCOUNTS = { fees: 3130, wip: 1476, vat25: 2611, receivable: 1510 } as const;
export const PHASES = { sketch: 'Skiss', system: 'Systemhandling', construction: 'Bygghandling', followup: 'Byggskede' } as const;
export type Phase = keyof typeof PHASES;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);

/** Färdiggrad i promille */
export function completion(hours: number, budget: number, done: boolean) {
  if (done) return 1000;
  if (budget <= 0) return 0;
  return Math.min(1000, Math.round(hours / budget * 1000));
}
/** Upparbetad intäkt för en fast fas: (arvode + ÄTA) × färdiggrad */
export const earned = (fee: number, changes: number, permille: number) => Math.round((fee + changes) * permille / 1000);
export const recognizeLines = (delta: number): L[] => nz([{ account: ACCOUNTS.wip, amount: delta }, { account: ACCOUNTS.fees, amount: -delta }]);
/** Faktura: fast fas minskar pågående uppdrag, löpande räkning är intäkt direkt */
export function invoiceLines(net: number, fixed: boolean) {
  const vat = Math.round(net * 25 / 100);
  return { vat, lines: [{ account: ACCOUNTS.receivable, amount: net + vat }, { account: fixed ? ACCOUNTS.wip : ACCOUNTS.fees, amount: -net }, { account: ACCOUNTS.vat25, amount: -vat }] };
}
export const overBudget = (hours: number, budget: number) => budget > 0 && hours > budget;
/** "7,5" → 7.5 timmar (två decimaler) */
export function parseHours(s: string): number | null {
  const v = Number(String(s).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(v) && v > 0 && v <= 10000 ? Math.round(v * 100) / 100 : null;
}
