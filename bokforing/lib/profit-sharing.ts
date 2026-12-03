// Vinstandelsstiftelse: bolaget avsätter en andel av resultatet till en stiftelse för de anställda.
// Arbetsgivaren betalar särskild löneskatt (24,26 % 2026) på bidraget i stället för arbetsgivaravgifter. Ren logik, öre.

export const PAYROLL_TAX = 24.26;
export const ALLOC_ACCOUNT = 7690;
export const TAX_ACCOUNT = 7530;
export const TAX_DEBT = 2514;
export const FOUNDATION_DEBT = 2890;

export interface Plan { percent: number; threshold: number; maxPerEmployee: number | null; distribution: 'equal' | 'hours' }

/** Avsättning enligt villkoren: andel av resultatet över tröskeln, högst taket per anställd */
export function allocation(plan: Plan, profit: number, employees: number): { amount: number; tax: number } {
  const base = Math.max(0, profit - plan.threshold);
  let amount = Math.round((base * plan.percent) / 100);
  if (plan.maxPerEmployee != null) amount = Math.min(amount, plan.maxPerEmployee * employees);
  amount = Math.floor(amount / 100) * 100;
  return { amount, tax: Math.round((amount * PAYROLL_TAX) / 100) };
}

/** Fördelning per anställd: lika eller efter arbetade timmar. Summan blir exakt beloppet. */
export function distribute(amount: number, emps: { id: number; name: string; hours: number }[], mode: 'equal' | 'hours'): { id: number; name: string; amount: number }[] {
  if (!emps.length || amount <= 0) return [];
  let weights = emps.map((e) => (mode === 'hours' ? Math.max(0, e.hours) : 1));
  if (weights.every((w) => w === 0)) weights = emps.map(() => 1);
  const total = weights.reduce((a, b) => a + b, 0);
  const out = emps.map((e, i) => ({ id: e.id, name: e.name, amount: Math.floor((amount * weights[i]) / total) }));
  let rest = amount - out.reduce((a, o) => a + o.amount, 0);
  for (let i = 0; rest > 0; i = (i + 1) % out.length, rest--) out[i].amount++;
  return out;
}
