// Utsända och gränsgångare. Socialförsäkring: inom EU/EES, Schweiz och Storbritannien (förordning 883/2004) får en utsänd behålla
// svensk socialförsäkring i högst 24 månader med intyg A1 från Försäkringskassan. Utanför EU utan konvention: svensk försäkring vid utsändning kortare än ett år.
// Skatt: sexmånadersregeln (minst sex månader, beskattad i arbetslandet) och ettårsregeln (minst ett år i samma land), IL 3 kap 9–10 §§,
// med högst sex dagar i Sverige per hel månad eller 72 dagar per anställningsår. 183-dagarsregeln i skatteavtal. Ren logik.

export const EU_EEA = ['AT','BE','BG','CY','CZ','DE','DK','EE','ES','FI','FR','GR','HR','HU','IE','IT','LT','LU','LV','MT','NL','PL','PT','RO','SI','SK','IS','LI','NO','CH','GB'];
export const MAX_POSTING_MONTHS = 24;

/** Hela månader från start till och med slut (en dag före samma datum räknas som full månad) */
export function fullMonths(start: string, end: string): number {
  const s = new Date(start + 'T00:00:00Z'), e = new Date(end + 'T00:00:00Z');
  e.setUTCDate(e.getUTCDate() + 1);
  let m = (e.getUTCFullYear() - s.getUTCFullYear()) * 12 + (e.getUTCMonth() - s.getUTCMonth());
  if (e.getUTCDate() < s.getUTCDate()) m--;
  return Math.max(0, m);
}

export interface Assignment { kind: 'posted' | 'cross_border'; country: string; start: string; end: string; daysInSweden: number; taxedAbroad: boolean; peAbroad: boolean; daysAbroad12m: number; a1From: string | null; a1To: string | null }

/** Vilket land tar ut sociala avgifter */
export function socialSecurity(a: Assignment): { country: 'SE' | 'abroad' | 'check'; reason: string; needsA1: boolean } {
  const months = fullMonths(a.start, a.end);
  if (a.kind === 'cross_border') return { country: 'check', reason: 'Gränsgångare: arbetar i flera länder eller bor i annat land – ansök om fastställande av tillämplig lagstiftning', needsA1: true };
  if (EU_EEA.includes(a.country)) {
    if (months <= MAX_POSTING_MONTHS) return { country: 'SE', reason: `Utsänd inom EU/EES högst ${MAX_POSTING_MONTHS} månader: svenska arbetsgivaravgifter med intyg A1`, needsA1: true };
    return { country: 'abroad', reason: `Utsändningen är längre än ${MAX_POSTING_MONTHS} månader: arbetslandets socialförsäkring gäller`, needsA1: false };
  }
  if (months < 12) return { country: 'SE', reason: 'Land utanför EU utan konvention: svensk socialförsäkring vid utsändning kortare än ett år (kontrollera om konvention finns)', needsA1: false };
  return { country: 'check', reason: 'Land utanför EU och minst ett år: kontrollera konvention om social trygghet', needsA1: false };
}

/** Skatt på lönen: ettårsregeln, sexmånadersregeln eller 183-dagarsregeln */
export function taxRule(a: Assignment): { rule: 'one_year' | 'six_months' | '183_days' | 'swedish'; taxFreeInSweden: boolean; reason: string } {
  const months = fullMonths(a.start, a.end);
  const allowed = Math.max(months * 6, Math.floor(months / 12) * 72); // sex dagar per hel månad eller 72 dagar per anställningsår
  const visitsOk = a.daysInSweden <= allowed;
  if (a.kind === 'posted' && months >= 12 && visitsOk) return { rule: 'one_year', taxFreeInSweden: true, reason: `Ettårsregeln: minst ett år i samma land och högst ${allowed} dagar i Sverige` };
  if (a.kind === 'posted' && months >= 6 && a.taxedAbroad && visitsOk) return { rule: 'six_months', taxFreeInSweden: true, reason: `Sexmånadersregeln: minst sex månader och beskattad i arbetslandet, högst ${allowed} dagar i Sverige` };
  if (a.daysAbroad12m <= 183 && !a.peAbroad) return { rule: '183_days', taxFreeInSweden: false, reason: 'Högst 183 dagar i arbetslandet och lönen belastar inte fast driftställe där: beskattas i Sverige enligt skatteavtalet' };
  return { rule: 'swedish', taxFreeInSweden: false, reason: 'Ingen undantagsregel uppfylld: lönen beskattas i Sverige och kan även beskattas i arbetslandet (avräkning)' };
}

/** A1-intygets status */
export function a1Status(a: Assignment, today: string): 'ok' | 'missing' | 'expires_soon' | 'expired' | 'not_needed' {
  if (!socialSecurity(a).needsA1) return 'not_needed';
  if (a.end < today) return 'not_needed';
  if (!a.a1To) return 'missing';
  if (a.a1To < today) return 'expired';
  const d = (new Date(a.a1To).getTime() - new Date(today).getTime()) / 864e5;
  if (a.a1To < a.end && d <= 60) return 'expires_soon';
  return 'ok';
}
