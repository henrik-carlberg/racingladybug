// Begravningsbyrå (ren logik). Belopp i öre.
// Utlägg som byrån betalar i dödsboets namn (kyrkogårdsförvaltningens avgifter, dödsannons, tryck) vidarefaktureras utan moms
// och påverkar inte resultatet: de bokförs som fordran på dödsboet. Byråns egna tjänster och varor (arvode, kista, transport)
// är momspliktiga med 25 %. Förskott från dödsboet är en skuld tills slutfakturan ställs ut.
export type Kind = 'service' | 'outlay';
export const KIND_LABELS: Record<Kind, string> = { service: 'Egen tjänst eller vara (25 % moms)', outlay: 'Utlägg för dödsboet (utan moms)' };
export const ACCOUNTS = { receivable: 1510, outlay: 1686, advance: 2420, sales: 3001, outVat: 2611 } as const;
export const STALE_DAYS = 60;

const OUTLAY_WORDS = ['kyrkogård', 'gravöppning', 'gravsättning', 'gravplats', 'krematori', 'kremation', 'dödsannons', 'annons', 'tryckeri', 'officiant', 'kyrkans avgift', 'begravningsavgift'];
const SERVICE_WORDS = ['arvode', 'kista', 'urna', 'transport', 'administration', 'byråns'];

/** Varning när posten ser felklassad ut */
export function misclassified(kind: Kind, description: string) {
  const d = description.toLowerCase();
  if (kind === 'service') return OUTLAY_WORDS.some((w) => d.includes(w));
  return SERVICE_WORDS.some((w) => d.includes(w));
}

export const outlayLines = (amount: number, bank: number) => [{ account: ACCOUNTS.outlay, amount }, { account: bank, amount: -amount }];
export const advanceLines = (amount: number, bank: number) => [{ account: bank, amount }, { account: ACCOUNTS.advance, amount: -amount }];

/** Slutfaktura: tjänster med moms + utlägg utan moms, minus förskott */
export function finalLines(o: { services: number; outlays: number; advance: number }) {
  const vat = Math.round(o.services * 20 / 100);
  const total = o.services + o.outlays;
  const due = total - o.advance;
  if (due < 0) throw new Error('Förskottet överstiger fakturan');
  const lines: { account: number; amount: number }[] = [];
  if (due) lines.push({ account: ACCOUNTS.receivable, amount: due });
  if (o.advance) lines.push({ account: ACCOUNTS.advance, amount: o.advance });
  if (o.services) lines.push({ account: ACCOUNTS.sales, amount: -(o.services - vat) });
  if (vat) lines.push({ account: ACCOUNTS.outVat, amount: -vat });
  if (o.outlays) lines.push({ account: ACCOUNTS.outlay, amount: -o.outlays });
  return { lines, vat, total, due };
}
