// Vård och tandvård (ren logik). Belopp i öre.
// Sjukvård och tandvård är undantagna från moms (ML 10 kap 3–4 §§) när behandlingen har ett medicinskt syfte.
// Estetiska behandlingar utan medicinskt syfte (t.ex. botox, fillers, tandblekning) är momspliktiga med 25 %.
// I blandad verksamhet dras gemensam ingående moms av med den momspliktiga andelen av omsättningen.
import { deductionShare } from './vat-advanced';
export type Category = 'medical' | 'dental' | 'aesthetic';
export const CATEGORY_LABELS: Record<Category, string> = { medical: 'Sjukvård (momsfri)', dental: 'Tandvård (momsfri)', aesthetic: 'Estetisk behandling (25 % moms)' };
export const ACCOUNTS = { exempt: 3004, region: 3006, taxable: 3001, outVat: 2611, inVat: 2641, nonDeductible: 6991 } as const;
const AESTHETIC_WORDS = ['botox', 'filler', 'blekning', 'tandblek', 'fettsug', 'laser hårborttagning', 'hårborttagning', 'skönhet', 'kosmetisk', 'rynk'];

export const exempt = (c: Category) => c !== 'aesthetic';

/** Varning när namnet tyder på estetisk behandling men den är klassad som momsfri vård */
export const suspicious = (name: string, c: Category) => exempt(c) && AESTHETIC_WORDS.some((w) => name.toLowerCase().includes(w));

/** Försäljning: momsfri vård (patientavgift eller ersättning från regionen) eller estetik med moms. amount = pris inkl. eventuell moms. */
export function saleLines(o: { category: Category; payer: 'patient' | 'region'; amount: number; bank: number }) {
  if (exempt(o.category)) return { net: o.amount, vat: 0, lines: [{ account: o.bank, amount: o.amount }, { account: o.payer === 'region' ? ACCOUNTS.region : ACCOUNTS.exempt, amount: -o.amount }] };
  const vat = Math.round(o.amount * 20 / 100);
  return { net: o.amount - vat, vat, lines: [{ account: o.bank, amount: o.amount }, { account: ACCOUNTS.taxable, amount: -(o.amount - vat) }, { account: ACCOUNTS.outVat, amount: -vat }] };
}

/** Jämkning för året: ej avdragsgill del av gemensam ingående moms */
export function yearAdjustment(o: { taxable: number; exempt: number; commonVat: number }) {
  const share = deductionShare(o.taxable, o.exempt);
  const nonDeductible = Math.round(o.commonVat * (100 - share) / 100);
  return { share, nonDeductible, deductible: o.commonVat - nonDeductible };
}
