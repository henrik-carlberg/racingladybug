// Checklistor när någon börjar och slutar. Vissa punkter kontrolleras automatiskt mot registren.

export type ChecklistKind = 'start' | 'end';
export interface ChecklistItem { key: string; title: string; auto?: boolean; link?: string }

export const CHECKLIST: Record<ChecklistKind, ChecklistItem[]> = {
  start: [
    { key: 'contract', title: 'Anställningsavtal skrivet och undertecknat' },
    { key: 'tax', title: 'Skattetabell eller skattesats registrerad', auto: true, link: 'anstallda' },
    { key: 'bank', title: 'Bankkonto för lön registrerat', auto: true, link: 'anstallda' },
    { key: 'equipment', title: 'Utrustning utlämnad (dator, telefon)', auto: true, link: 'it-utrustning' },
    { key: 'access', title: 'Behörigheter och inloggningar ordnade' },
    { key: 'intro', title: 'Introduktion: arbetsmiljö, rutiner och kontaktpersoner' },
  ],
  end: [
    { key: 'equipment_return', title: 'Utrustning återlämnad', auto: true, link: 'it-utrustning' },
    { key: 'keys_return', title: 'Nycklar, passerkort och koder återlämnade', auto: true, link: 'nycklar' },
    { key: 'access_removed', title: 'Behörigheter och inloggning borttagna', auto: true },
    { key: 'final_pay', title: 'Slutlön med semesterersättning', link: 'slutlon' },
    { key: 'certificate', title: 'Arbetsgivarintyg och tjänstgöringsintyg', link: 'intyg' },
    { key: 'exit_talk', title: 'Avslutningssamtal hållet' },
  ],
};

export interface EmployeeFacts { taxSet: boolean; bankSet: boolean; equipmentAssigned: number; hasLogin: boolean; keysOut?: number }

/** Automatiskt uppfyllda punkter utifrån registren */
export function autoDone(kind: ChecklistKind, key: string, f: EmployeeFacts): boolean | null {
  if (kind === 'start') {
    if (key === 'tax') return f.taxSet;
    if (key === 'bank') return f.bankSet;
    if (key === 'equipment') return f.equipmentAssigned > 0;
  } else {
    if (key === 'equipment_return') return f.equipmentAssigned === 0;
    if (key === 'access_removed') return !f.hasLogin;
    if (key === 'keys_return') return (f.keysOut ?? 0) === 0;
  }
  return null;
}

/** Vilka checklistor som ska finnas: start för den som börjat inom 90 dagar eller börjar senare, slut när slutdatum är satt */
export function neededKinds(e: { start: string | null; end: string | null }, today: string): ChecklistKind[] {
  const out: ChecklistKind[] = [];
  const since = new Date(Date.parse(today + 'T12:00:00Z') - 90 * 864e5).toISOString().slice(0, 10);
  if (e.start && e.start >= since) out.push('start');
  if (e.end) out.push('end');
  return out;
}
