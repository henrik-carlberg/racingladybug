// Kontospecifikationer: specifikationen ska summera till huvudbokens saldo och signeras av upprättare och granskare. Belopp i öre (debet +).
export type SpecStatus = 'missing' | 'draft' | 'diff' | 'prepared' | 'reviewed' | 'changed';
export const STATUS: Record<SpecStatus, string> = { missing: 'Ingen specifikation', draft: 'Påbörjad', diff: 'Differens', prepared: 'Upprättad – väntar på granskning', reviewed: 'Granskad', changed: 'Saldot har ändrats efter signering' };
export function status(o: { exists: boolean; lines: number[]; balance: number; preparedAt: string | null; reviewedAt: string | null; signedBalance: number | null }): { status: SpecStatus; diff: number } {
  const sum = o.lines.reduce((a, x) => a + x, 0), diff = o.balance - sum;
  if (!o.exists) return { status: o.balance === 0 ? 'reviewed' : 'missing', diff: o.balance };
  if ((o.preparedAt || o.reviewedAt) && o.signedBalance != null && o.signedBalance !== o.balance) return { status: 'changed', diff };
  if (diff !== 0) return { status: o.lines.length ? 'diff' : 'draft', diff };
  if (o.reviewedAt) return { status: 'reviewed', diff };
  if (o.preparedAt) return { status: 'prepared', diff };
  return { status: 'draft', diff };
}
export const done = (s: SpecStatus) => s === 'reviewed';
