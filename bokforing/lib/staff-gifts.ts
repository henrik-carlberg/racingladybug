// Personalgåvor enligt Skatteverket (belopp inklusive moms):
// julgåva 600 kr (2026; 550 kr 2025, 500 kr tidigare), högst en per år;
// jubileumsgåva 1 800 kr när företaget firar 25-, 50-, 75- eller 100-årsjubileum, inte oftare än vart 25:e år;
// minnesgåva 15 000 kr till varaktigt anställda (minst sex år) vid jämna födelsedagar från 50 år, efter minst 20 års anställning
// eller när anställningen upphör – en gång (utöver vid anställningens slut).
// Överstiger gåvan gränsen är hela värdet en skattepliktig förmån.
export type GiftKind = 'christmas' | 'jubilee' | 'memorial';
export const GIFT_LIMITS: Record<GiftKind, number> = { christmas: 60000, jubilee: 180000, memorial: 1500000 };
export const GIFT_LABELS: Record<GiftKind, string> = { christmas: 'Julgåva', jubilee: 'Jubileumsgåva', memorial: 'Minnesgåva' };

/** Gränsen för året gåvan ges (julgåvans gräns har höjts) */
export function giftLimit(kind: GiftKind, year: number): number {
  if (kind !== 'christmas') return GIFT_LIMITS[kind];
  return year >= 2026 ? 60000 : year === 2025 ? 55000 : 50000;
}

export interface Gift { id?: number; kind: GiftKind; givenOn: string; amount: number; atTermination?: boolean }

/** Skattepliktig förmån för en gåva givet tidigare gåvor till samma anställd. employmentStart behövs för kravet på varaktig anställning vid minnesgåva. */
export function giftBenefit(g: Gift, earlier: Gift[], employmentStart?: string | null): { benefit: number; reason: string | null } {
  const y = Number(g.givenOn.slice(0, 4));
  const limit = giftLimit(g.kind, y);
  if (g.amount > limit) return { benefit: g.amount, reason: `Över gränsen ${limit / 100} kr` };
  if (g.kind === 'christmas' && earlier.some((e) => e.kind === 'christmas' && e.givenOn.slice(0, 4) === g.givenOn.slice(0, 4))) return { benefit: g.amount, reason: 'Mer än en julgåva samma år' };
  if (g.kind === 'jubilee') {
    const prev = earlier.find((e) => e.kind === 'jubilee' && e.givenOn <= g.givenOn && y - Number(e.givenOn.slice(0, 4)) < 25);
    if (prev) return { benefit: g.amount, reason: `Jubileumsgåva även ${prev.givenOn} (företagets jubileum, högst vart 25:e år)` };
  }
  if (g.kind === 'memorial') {
    if (employmentStart && yearsBetween(employmentStart, g.givenOn) < 6) return { benefit: g.amount, reason: 'Kortare anställning än sex år (inte varaktigt anställd)' };
    const prev = earlier.find((e) => e.kind === 'memorial' && !e.atTermination);
    if (prev && !g.atTermination) return { benefit: g.amount, reason: `Minnesgåva även ${prev.givenOn} (en gång, utöver vid anställningens slut)` };
  }
  return { benefit: 0, reason: null };
}

/** Hela år mellan två datum */
export function yearsBetween(from: string, to: string): number {
  let n = Number(to.slice(0, 4)) - Number(from.slice(0, 4));
  if (to.slice(5) < from.slice(5)) n--;
  return n;
}

const addYears = (iso: string, n: number) => `${Number(iso.slice(0, 4)) + n}${iso.slice(4)}`;

/** Kommande tillfällen för minnesgåva: jämna födelsedagar från 50 år och 20 års anställning, inom horisonten */
export function upcomingOccasions(emps: { id: number; name: string; birth: string | null; start: string | null }[], from: string, to: string) {
  const out: { employeeId: number; name: string; date: string; reason: string }[] = [];
  for (const e of emps) {
    if (e.birth) for (let age = 50; age <= 100; age += 10) { const d = addYears(e.birth, age); if (d >= from && d <= to) out.push({ employeeId: e.id, name: e.name, date: d, reason: `Fyller ${age} år` }); }
    if (e.start) { const d = addYears(e.start, 20); if (d >= from && d <= to) out.push({ employeeId: e.id, name: e.name, date: d, reason: '20 år i bolaget' }); }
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
