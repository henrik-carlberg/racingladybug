// Attestordning: beloppsgränser per person och typ. Belopp i öre; null = obegränsat.
export type Kind = 'supplier_invoice' | 'payment' | 'expense';
export const KINDS: Record<Kind, string> = { supplier_invoice: 'Attest av leverantörsfakturor', payment: 'Betalning av leverantörsfakturor och utlägg', expense: 'Attest av utlägg' };
export type Limit = { user_id: number; kind: Kind; max_amount: number | null };
export type Delegation = { from_user: number; to_user: number; from_date: string; to_date: string };

/** Gällande gräns för användaren: egen gräns eller den högsta från någon hen ersätter i dag. Ingen gräns upplagd för typen = inga begränsningar. */
export function effective(o: { limits: Limit[]; delegations: Delegation[]; userId: number; owner: boolean; kind: Kind; today: string }) {
  const forKind = o.limits.filter((l) => l.kind === o.kind);
  if (!forKind.length) return { configured: false, limit: null as number | null, via: null as number | null };
  const candidates: { limit: number | null; via: number | null }[] = [];
  const own = forKind.find((l) => l.user_id === o.userId);
  if (own) candidates.push({ limit: own.max_amount, via: null });
  else if (o.owner) candidates.push({ limit: null, via: null });
  for (const d of o.delegations.filter((x) => x.to_user === o.userId && x.from_date <= o.today && x.to_date >= o.today)) {
    const l = forKind.find((x) => x.user_id === d.from_user);
    if (l) candidates.push({ limit: l.max_amount, via: d.from_user });
  }
  if (!candidates.length) return { configured: true, limit: 0, via: null };
  const best = candidates.reduce((b, c) => (b.limit == null ? b : c.limit == null || c.limit > b.limit ? c : b));
  return { configured: true, ...best };
}
export const exceeds = (limit: number | null, amount: number) => limit != null && amount > limit;
