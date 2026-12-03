// Investeraravdrag (inkomstskattelagen 43 kap) – företagets villkor och underlag per investerare (ren logik). Belopp i öre.
export const RATE_PCT = 50;
export const MAX_DEDUCTION = 65000000;      // 650 000 kr per investerare och år (motsvarar 1,3 mnkr)
export const MIN_PAYROLL = 30000000;        // löneunderlag minst 300 000 kr betalningsåret eller året efter
export const MAX_EMPLOYEES = 50;            // medelantal anställda och delägare lägre än 50
export const MAX_SIZE = 8000000000;         // nettoomsättning eller balansomslutning högst 80 mnkr
export const COMPANY_CAP = 2000000000;      // högst 20 mnkr i avdragsgrundande belopp per år och företag
export const MAX_VOTES_PCT = 40;            // investeraren med närstående högst 40 % av rösterna efter förvärvet
export const HOLD_YEARS = 5;                // avyttring före utgången av femte året efter betalningsåret återför avdraget

export interface Issue { avgEmployees: number; turnover: number; balanceTotal: number; payrollBase: number; mainBusiness: boolean; difficulty: boolean; listed: boolean }
export type Check = { key: string; label: string; ok: boolean };

export function companyChecks(i: Issue, raised: number): Check[] {
  return [
    { key: 'employees', label: `Medelantal anställda och delägare lägre än ${MAX_EMPLOYEES}`, ok: i.avgEmployees < MAX_EMPLOYEES },
    { key: 'size', label: 'Nettoomsättning eller balansomslutning högst 80 mnkr', ok: Math.min(i.turnover, i.balanceTotal) <= MAX_SIZE },
    { key: 'payroll', label: 'Löneunderlag minst 300 000 kr betalningsåret eller året efter', ok: i.payrollBase >= MIN_PAYROLL },
    { key: 'business', label: 'Bedriver till huvudsaklig del rörelse', ok: i.mainBusiness },
    { key: 'difficulty', label: 'Inte i ekonomiska svårigheter', ok: !i.difficulty },
    { key: 'listed', label: 'Andelarna är inte marknadsnoterade', ok: !i.listed },
    { key: 'cap', label: 'Högst 20 mnkr i avdragsgrundande belopp under året', ok: raised <= COMPANY_CAP },
  ];
}

/** Avdragsunderlag: hälften av betalt belopp, högst 650 000 kr per investerare och år (summerat över investerarens förvärv i företaget) */
export const deduction = (paidThisYear: number) => Math.min(Math.floor(paidThisYear * RATE_PCT / 100), MAX_DEDUCTION);

/** Kontrolluppgift (KU28) lämnas av företaget senast 31 januari året efter betalningsåret */
export const kuDue = (paidYear: number) => `${paidYear + 1}-01-31`;
export const holdUntil = (paidYear: number) => `${paidYear + HOLD_YEARS}-12-31`;

/** Återföring: avyttring inom innehavstiden eller värdeöverföring från företaget till investeraren */
export function recapture(s: { disposedOn: string | null; valueTransfer: number }, paidYear: number): 'disposed' | 'value_transfer' | null {
  if (s.disposedOn && s.disposedOn <= holdUntil(paidYear)) return 'disposed';
  if (s.valueTransfer > 0) return 'value_transfer';
  return null;
}

export function investorOk(s: { votesPct: number }) { return s.votesPct <= MAX_VOTES_PCT; }

/** Personnummer: tolv siffror utan bindestreck, åtta första är ett giltigt datum, kontrollsiffra enligt Luhn */
export function validPnr(s: string): boolean {
  const d = (s || '').replace(/\D/g, '');
  const ten = d.length === 12 ? d.slice(2) : d.length === 10 ? d : '';
  if (!ten) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) { let v = Number(ten[i]) * (i % 2 === 0 ? 2 : 1); if (v > 9) v -= 9; sum += v; }
  return (10 - (sum % 10)) % 10 === Number(ten[9]);
}
