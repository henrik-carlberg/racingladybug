// Taxi (ren logik). Belopp i öre. Persontransporter har 6 % moms.
export const VAT_PCT = 6;
export const ACCOUNTS = { cash: 1910, card: 1580, invoiced: 1510, income: 3003, vat: 2631 } as const;

export const gross = (s: { cash: number; card: number; invoiced: number }) => s.cash + s.card + s.invoiced;
/** Moms ur belopp inklusive moms */
export function split(g: number) { const vat = Math.round(g * VAT_PCT / (100 + VAT_PCT)); return { vat, net: g - vat }; }

export function shiftLines(s: { cash: number; card: number; invoiced: number }) {
  const g = gross(s), { vat, net } = split(g);
  return [
    ...(s.cash ? [{ account: ACCOUNTS.cash, amount: s.cash }] : []),
    ...(s.card ? [{ account: ACCOUNTS.card, amount: s.card }] : []),
    ...(s.invoiced ? [{ account: ACCOUNTS.invoiced, amount: s.invoiced }] : []),
    { account: ACCOUNTS.income, amount: -net },
    ...(vat ? [{ account: ACCOUNTS.vat, amount: -vat }] : []),
  ];
}

/** Körpassnummer som saknas i följden från taxametern (mellan lägsta och högsta registrerade) */
export function missingPasses(nos: number[]): number[] {
  if (!nos.length) return [];
  const set = new Set(nos), lo = Math.min(...nos), hi = Math.max(...nos), out: number[] = [];
  for (let n = lo; n <= hi && out.length < 50; n++) if (!set.has(n)) out.push(n);
  return out;
}

/** Förarens provision: procent av körintäkten exklusive moms */
export const commission = (net: number, pct: number) => Math.round(net * pct / 100);

/** Avstämning mot redovisningscentralens månadsrapport (inklusive moms); högst 1 kr i avrundningsdifferens */
export function reconcile(shiftsGross: number, reported: number | null) {
  if (reported == null) return { diff: null as number | null, ok: false, missing: true };
  const diff = shiftsGross - reported;
  return { diff, ok: Math.abs(diff) <= 100, missing: false };
}
