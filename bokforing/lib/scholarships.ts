// Stipendier (ren logik). Inkomstskattelagen 8 kap 5 §: stipendier för mottagarens utbildning är skattefria,
// andra stipendier är skattefria om de inte betalas ut periodiskt. Ett stipendium som är ersättning för arbete
// (motprestation) eller betalas av arbetsgivaren är lön.
export type Verdict = 'tax_free' | 'taxable' | 'salary';
export const VERDICT_LABELS: Record<Verdict, string> = {
  tax_free: 'Skattefritt',
  taxable: 'Skattepliktigt (periodiskt, inte för utbildning)',
  salary: 'Lön – motprestation eller från arbetsgivaren',
};
export const EXPENSE_ACCOUNT = 6990;

export function classify(s: { forEducation: boolean; periodic: boolean; counterPerformance: boolean; fromEmployer: boolean }): Verdict {
  if (s.counterPerformance || s.fromEmployer) return 'salary';
  if (s.forEducation) return 'tax_free';
  return s.periodic ? 'taxable' : 'tax_free';
}
export const needsReporting = (v: Verdict) => v !== 'tax_free';
