// Personalgåvor enligt Skatteverket: julgåva 500 kr, jubileumsgåva 1 800 kr (högst en gång per fem år), minnesgåva 15 000 kr – inklusive moms.
// Överstiger gåvan gränsen är hela värdet en skattepliktig förmån.
export type GiftKind = 'christmas' | 'jubilee' | 'memorial';
export const GIFT_LIMITS: Record<GiftKind, number> = { christmas: 50000, jubilee: 180000, memorial: 1500000 };
export const GIFT_LABELS: Record<GiftKind, string> = { christmas: 'Julgåva', jubilee: 'Jubileumsgåva', memorial: 'Minnesgåva' };

export interface Gift { id?: number; kind: GiftKind; givenOn: string; amount: number }

/** Skattepliktig förmån för en gåva givet tidigare gåvor till samma anställd */
export function giftBenefit(g: Gift, earlier: Gift[]): { benefit: number; reason: string | null } {
  if (g.amount > GIFT_LIMITS[g.kind]) return { benefit: g.amount, reason: `Över gränsen ${GIFT_LIMITS[g.kind] / 100} kr` };
  if (g.kind === 'christmas' && earlier.some((e) => e.kind === 'christmas' && e.givenOn.slice(0, 4) === g.givenOn.slice(0, 4))) return { benefit: g.amount, reason: 'Mer än en julgåva samma år' };
  if (g.kind === 'jubilee') {
    const y = Number(g.givenOn.slice(0, 4));
    const prev = earlier.find((e) => e.kind === 'jubilee' && e.givenOn < g.givenOn && y - Number(e.givenOn.slice(0, 4)) < 5);
    if (prev) return { benefit: g.amount, reason: `Jubileumsgåva även ${prev.givenOn} (högst en gång per fem år)` };
  }
  return { benefit: 0, reason: null };
}

const addYears = (iso: string, n: number) => `${Number(iso.slice(0, 4)) + n}${iso.slice(4)}`;

/** Kommande tillfällen för jubileumsgåva: 50 år och 25 års anställning, inom horisonten */
export function upcomingJubilees(emps: { id: number; name: string; birth: string | null; start: string | null }[], from: string, to: string) {
  const out: { employeeId: number; name: string; date: string; reason: string }[] = [];
  for (const e of emps) {
    if (e.birth) { const d = addYears(e.birth, 50); if (d >= from && d <= to) out.push({ employeeId: e.id, name: e.name, date: d, reason: 'Fyller 50 år' }); }
    if (e.start) { const d = addYears(e.start, 25); if (d >= from && d <= to) out.push({ employeeId: e.id, name: e.name, date: d, reason: '25 år i bolaget' }); }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Födelsedatum ur personnumret (ÅÅÅÅMMDDNNNN) */
export function birthFromPnr(pnr: string): string | null {
  const d = pnr.replace(/\D/g, '');
  if (d.length !== 12) return null;
  const day = Number(d.slice(6, 8)) > 60 ? String(Number(d.slice(6, 8)) - 60).padStart(2, '0') : d.slice(6, 8); // samordningsnummer
  return `${d.slice(0, 4)}-${d.slice(4, 6)}-${day}`;
}
