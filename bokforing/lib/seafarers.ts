// Sjöinkomst och sjöfartsstöd (ren logik). Belopp i öre.
// Sjöinkomst: lön för arbete ombord på svenskt eller annat EES-handelsfartyg. Sjöinkomstavdraget är 35 000 kr (närfart)
// eller 36 000 kr (fjärrfart) för helt år och ges med 1/365 per dag med sjöinkomst (inkomstskattelagen 64 kap 2 §).
// Utländskt fartyg i oceanfart: lönen kan vara skattefri om vistelsen utomlands är minst 183 dagar under en tolvmånadersperiod.
export const DEDUCTION = { near: 3500000, far: 3600000 } as const;
export const OCEAN_DAYS = 183;
export const SUPPORT_ACCOUNT = 3988;   // erhållna bidrag för personal

export type Flag = 'SE' | 'EES' | 'other';
export type Area = 'near' | 'far';
export const AREA_LABELS: Record<Area, string> = { near: 'Närfart', far: 'Fjärrfart' };
export const FLAG_LABELS: Record<Flag, string> = { SE: 'Svenskt', EES: 'Annat EES-land', other: 'Utanför EES' };

const dayNo = (iso: string) => Math.floor(Date.parse(iso + 'T00:00:00Z') / 864e5);
/** Dagar i intervallet (båda inräknade) som faller inom [from, to] */
export function overlapDays(a: { from: string; to: string }, from: string, to: string) {
  const s = Math.max(dayNo(a.from), dayNo(from)), e = Math.min(dayNo(a.to), dayNo(to));
  return e >= s ? e - s + 1 : 0;
}

export interface Period { from: string; to: string; flag: Flag; area: Area; ocean: boolean }

/** Sjöinkomstdagar per fartområde under ett år och sjöinkomstavdraget (högst 365 dagar) */
export function yearDeduction(periods: Period[], year: number) {
  const from = `${year}-01-01`, to = `${year}-12-31`;
  let near = 0, far = 0;
  for (const p of periods) {
    if (p.flag === 'other') continue;
    const d = overlapDays(p, from, to);
    if (p.area === 'far') far += d; else near += d;
  }
  far = Math.min(far, 365); near = Math.min(near, 365 - far);
  const deduction = Math.round(DEDUCTION.far * far / 365) + Math.round(DEDUCTION.near * near / 365);
  return { near, far, days: near + far, deduction };
}

/** Oceanfartsregeln: dagar på utländskt fartyg i oceanfart under de tolv månaderna som slutar på ett datum */
export function oceanDays(periods: Period[], endOn: string) {
  const end = dayNo(endOn), start = new Date((end - 364) * 864e5).toISOString().slice(0, 10);
  return periods.filter((p) => p.flag === 'other' && p.ocean).reduce((s, p) => s + overlapDays(p, start, endOn), 0);
}

/** Dagar med sjöinkomst under en månad (fältet i arbetsgivardeklarationen) */
export function monthDays(periods: Period[], month: string) {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const out = { near: 0, far: 0 };
  for (const p of periods) if (p.flag !== 'other') out[p.area] += overlapDays(p, `${month}-01`, last);
  return out;
}

/** Sjöfartsstöd: motsvarar skatteavdrag och arbetsgivaravgifter för sjöinkomsten (svenskt eller EES-fartyg) */
export const support = (s: { tax: number; fees: number }) => s.tax + s.fees;
