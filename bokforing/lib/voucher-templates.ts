// Verifikationsmallar: rader med fasta belopp eller procent av ett grundbelopp, och schemaläggning. Belopp i öre (debet +, kredit −).
export type TLine = { account: number; amount: number };
export type Frequency = 'none' | 'monthly' | 'quarterly' | 'yearly';
export const FREQ: Record<Frequency, string> = { none: 'Ingen', monthly: 'Varje månad', quarterly: 'Varje kvartal', yearly: 'Varje år' };

export function validate(mode: 'fixed' | 'percent', lines: TLine[]) {
  if (lines.length < 2) return 'Mallen behöver minst två rader';
  if (lines.some((l) => !Number.isInteger(l.account) || l.account < 1000 || l.account > 9999)) return 'Ogiltigt konto';
  const sum = lines.reduce((s, l) => s + l.amount, 0);
  if (mode === 'fixed' && sum !== 0) return 'Debet och kredit måste vara lika stora';
  if (mode === 'percent' && Math.abs(sum) > 1e-9) return 'Procentsatserna måste summera till noll (debet + och kredit −)';
  return null;
}

/** Rader för ett tillfälle: procentrader räknas på grundbeloppet och öresavrundningen läggs på den största raden */
export function linesFor(mode: 'fixed' | 'percent', lines: TLine[], base: number | null) {
  if (mode === 'fixed') return lines.map((l) => ({ ...l }));
  if (base == null || base <= 0) throw new Error('Grundbelopp saknas');
  const out = lines.map((l) => ({ account: l.account, amount: Math.round(base * l.amount / 100) }));
  const diff = out.reduce((s, l) => s + l.amount, 0);
  if (diff) { const i = out.reduce((b, l, j) => (Math.abs(l.amount) > Math.abs(out[b].amount) ? j : b), 0); out[i].amount -= diff; }
  return out;
}

export function nextDate(d: string, f: Frequency) {
  if (f === 'none') return null;
  const n = f === 'monthly' ? 1 : f === 'quarterly' ? 3 : 12;
  const [y, m, day] = d.split('-').map(Number);
  const t = y * 12 + (m - 1) + n, ny = Math.floor(t / 12), nm = t % 12;
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return `${ny}-${String(nm + 1).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
}
