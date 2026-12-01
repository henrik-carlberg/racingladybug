// Dröjsmålsränta enligt räntelagen 6 §: referensränta + 8 procentenheter från förfallodagen. Belopp i öre.
export const INTEREST_ACCOUNT = 8313;
const days = (a: string, b: string) => Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 864e5));
export function interestFor(amount: number, ratePct: number, from: string, to: string) {
  return Math.round(amount * ratePct / 100 * days(from, to) / 365);
}
/** Ränta att debitera: från förfallodagen (eller där förra räntefakturan slutade) till betalningsdagen eller i dag */
export function due(o: { total: number; dueDate: string; paidDate: string | null; today: string; chargedTo: string | null; ratePct: number }) {
  const from = o.chargedTo && o.chargedTo > o.dueDate ? o.chargedTo : o.dueDate;
  const to = o.paidDate ?? o.today;
  if (to <= from) return { from, to, days: 0, amount: 0 };
  return { from, to, days: days(from, to), amount: interestFor(o.total, o.ratePct, from, to) };
}
/** Privatperson: inget organisationsnummer eller ett personnummer (månad 01–12 på plats 3–4 i tiosiffrigt nummer) */
export const isConsumer = (orgnr: string, vatNumber: string) => {
  if (vatNumber) return false;
  const d = orgnr.replace(/\D/g, '').slice(-10);
  if (!d) return true;
  return Number(d.slice(2, 4)) >= 1 && Number(d.slice(2, 4)) <= 12;
};
