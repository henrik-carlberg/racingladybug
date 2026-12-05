// Veterinärklinik (ren logik). Belopp i öre.
// Djursjukvård är momspliktig med 25 %, både behandling och läkemedel som lämnas ut.
// Vid direktreglering betalar djurägaren självrisken (fast del + procent av resten) och försäkringsbolaget resten.
// Hela tjänsten säljs till djurägaren; försäkringsbolagets del är en fordran på bolaget.
export const ACCOUNTS = { owner: 1510, insurer: 1521, services: 3062, drugs: 3063, vat: 2611 } as const;
export const INSURER_WARN_DAYS = 30;

/** Djurägarens del av totalen inkl. moms */
export function ownerShare(total: number, fixed: number, pct: number, insured: boolean) {
  if (!insured) return total;
  if (total <= fixed) return total;
  return Math.min(total, fixed + Math.round((total - fixed) * pct / 100));
}
export function visitLines(o: { services: number; drugs: number; fixed: number; pct: number; insured: boolean }) {
  const vat = Math.round((o.services + o.drugs) * 25 / 100);
  const total = o.services + o.drugs + vat;
  const owner = ownerShare(total, o.fixed, o.pct, o.insured), insurer = total - owner;
  const lines: { account: number; amount: number }[] = [];
  if (owner) lines.push({ account: ACCOUNTS.owner, amount: owner });
  if (insurer) lines.push({ account: ACCOUNTS.insurer, amount: insurer });
  if (o.services) lines.push({ account: ACCOUNTS.services, amount: -o.services });
  if (o.drugs) lines.push({ account: ACCOUNTS.drugs, amount: -o.drugs });
  lines.push({ account: ACCOUNTS.vat, amount: -vat });
  return { vat, total, owner, insurer, lines };
}
export const paidLines = (from: 'owner' | 'insurer', amount: number, bank: number) => [{ account: bank, amount }, { account: ACCOUNTS[from], amount: -amount }];
/** Försäkringsbolaget nekar: deras del flyttas till djurägaren */
export const deniedLines = (amount: number) => [{ account: ACCOUNTS.owner, amount }, { account: ACCOUNTS.insurer, amount: -amount }];
