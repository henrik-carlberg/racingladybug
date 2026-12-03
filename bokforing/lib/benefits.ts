import { GIFT_LIMITS } from './staff-gifts';

// Skattefria personalförmåner med tak per anställd och år (Skatteverkets belopp – kontrollera på skatteverket.se varje år). Ren logik, öre.

export const BENEFITS = {
  wellness: { label: 'Friskvårdsbidrag', cap: 500000, allOrNothing: true, help: 'Högst 5 000 kr per år inkl. moms. Blir summan högre är hela bidraget skattepliktigt.' },
  christmas: { label: 'Julgåva', cap: GIFT_LIMITS.christmas, allOrNothing: true, help: 'Högst 600 kr inkl. moms. Kostar gåvan mer är hela värdet skattepliktigt.' },
  anniversary: { label: 'Jubileumsgåva', cap: GIFT_LIMITS.jubilee, allOrNothing: true, help: 'Högst 1 800 kr inkl. moms, när företaget firar 25-, 50-, 75- eller 100-årsjubileum.' },
  memorial: { label: 'Minnesgåva', cap: GIFT_LIMITS.memorial, allOrNothing: true, help: 'Högst 15 000 kr inkl. moms till varaktigt anställda vid jämna födelsedagar från 50 år, efter 20 års anställning eller när anställningen upphör – en gång.' },
} as const;
export type BenefitKind = keyof typeof BENEFITS;
export const isBenefitKind = (k: string): k is BenefitKind => k in BENEFITS;

/** Ryms den nya förmånen inom årets tak? */
export function checkBenefit(kind: BenefitKind, usedThisYear: number, amount: number) {
  const b = BENEFITS[kind];
  if (amount <= 0) return { ok: false, left: Math.max(0, b.cap - usedThisYear), message: 'Ange ett belopp' };
  const left = Math.max(0, b.cap - usedThisYear);
  if (usedThisYear + amount <= b.cap) return { ok: true, left: left - amount, message: '' };
  return { ok: false, left, message: `${b.label} ryms inte inom det skattefria taket: ${(left / 100).toLocaleString('sv-SE')} kr kvar i år. ${b.help}` };
}
