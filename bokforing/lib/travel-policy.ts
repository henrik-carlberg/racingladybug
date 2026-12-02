// Resepolicy för utlägg: beloppsgräns per konto, ord som inte ersätts och kvitto över en viss summa

export interface PolicyRule { account: number; max: number; label: string }
export interface Policy { rules: PolicyRule[]; forbiddenWords: string[]; receiptOver: number | null }
export interface ClaimLine { id: number; kind: string; account: number | null; amount: number; description: string; hasReceipt: boolean; nights?: number | null }

export const DEFAULT_RULES: PolicyRule[] = [
  { account: 5831, max: 150000, label: 'Hotell i Sverige per natt' },
  { account: 5800, max: 300000, label: 'Resor (biljetter)' },
];

/** Avvikelser för en rad. Hotellgränsen gäller per natt om antalet nätter står i beskrivningen ("2 nätter"). */
export function lineFlags(line: ClaimLine, p: Policy): string[] {
  const out: string[] = [];
  if (line.kind === 'receipt' && line.account != null) {
    const rule = p.rules.find((r) => r.account === line.account);
    if (rule) {
      const nights = Number(line.description.match(/(\d+)\s*n(ä|a)tt/i)?.[1] ?? 1) || 1;
      const per = Math.round(line.amount / nights);
      if (per > rule.max) out.push(`Över gränsen för ${rule.label.toLowerCase()}: ${(per / 100).toLocaleString('sv-SE')} kr mot ${(rule.max / 100).toLocaleString('sv-SE')} kr`);
    }
  }
  const text = line.description.toLowerCase();
  const word = p.forbiddenWords.find((w) => w && new RegExp(`(^|[^a-zåäö])${w.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(text));
  if (word) out.push(`Ersätts inte enligt policyn (${word})`);
  if (line.kind === 'receipt' && p.receiptOver != null && line.amount > p.receiptOver && !line.hasReceipt) out.push(`Kvitto saknas (krävs över ${(p.receiptOver / 100).toLocaleString('sv-SE')} kr)`);
  return out;
}
