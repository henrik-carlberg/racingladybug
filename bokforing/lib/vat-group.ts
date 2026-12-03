// Mervärdesskattegrupp (ren logik). Belopp i öre.
// Bara företag under Finansinspektionens direkta tillsyn med fast etableringsställe i Sverige kan ingå (Skatteverkets ställningstagande 2025-08-12).
// Omsättning mellan medlemmarna är utanför momsen; grupphuvudmannen redovisar och betalar gruppens moms.

export interface Member { orgnr: string; fiSupervised: boolean; seEstablishment: boolean; joinedOn: string; leftOn: string | null }

/** Organisationsnummer som tio siffror (sekelsiffror och bindestreck tas bort) */
export function normOrg(s: string): string {
  const d = (s || '').replace(/\D/g, '');
  return d.length === 12 ? d.slice(2) : d;
}

export type Issue = 'not_fi' | 'no_se';
export const ISSUE_LABELS: Record<Issue, string> = {
  not_fi: 'Står inte under Finansinspektionens direkta tillsyn',
  no_se: 'Saknar fast etableringsställe i Sverige',
};

export function issues(m: Pick<Member, 'fiSupervised' | 'seEstablishment'>): Issue[] {
  const out: Issue[] = [];
  if (!m.fiSupervised) out.push('not_fi');
  if (!m.seEstablishment) out.push('no_se');
  return out;
}

/** Är medlemmen med i gruppen på ett visst datum? */
export const memberOn = (m: Pick<Member, 'joinedOn' | 'leftOn'>, date: string) => m.joinedOn <= date && (!m.leftOn || m.leftOn >= date);

/** Gruppens samlade momsdeklaration: utgående minus ingående moms, att betala i hela kronor (öre stryks) */
export function groupReturn(rows: { output: number; input: number }[]) {
  const output = rows.reduce((s, r) => s + r.output, 0);
  const input = rows.reduce((s, r) => s + r.input, 0);
  const net = output - input;
  return { output, input, net, toPay: Math.trunc(net / 100) * 100 };
}
