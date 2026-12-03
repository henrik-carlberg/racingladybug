// Arrende och jakträtt (ren logik). Belopp i öre.
// Upplåtelse av mark (arrende) är momsfri fastighetsupplåtelse (ML 10 kap). Upplåtelse av jakt- och fiskerätt är momspliktig med 25 %.
// Jordbruksarrende ska sägas upp senast ett år före arrendetidens utgång (JB 9 kap 4 §); övriga avtal här med tre månader.
export type Direction = 'out' | 'in';
export type Kind = 'farm' | 'hunting' | 'other';
export const KIND_LABELS: Record<Kind, string> = { farm: 'Jordbruksarrende', hunting: 'Jakträtt', other: 'Annat arrende' };
export const DIRECTION_LABELS: Record<Direction, string> = { out: 'Utarrenderat', in: 'Inarrenderat' };
export const ACCOUNTS = { income: 3911, hunting: 3045, cost: 5011, huntingCost: 6990, outVat: 2611, inVat: 2641, prepaidIncome: 2970, prepaidCost: 1710 } as const;

export const vatPct = (kind: Kind) => (kind === 'hunting' ? 25 : 0);

/** Indexuppräknad årsavgift: avgift × aktuellt index / basindex (avrundat till hela kronor) */
export function indexed(fee: number, base: number | null, current: number | null) {
  if (!base || !current) return fee;
  return Math.round(fee * current / base / 100) * 100;
}

/** Sista dag för uppsägning */
export function noticeDeadline(kind: Kind, endOn: string) {
  const [y, m, d] = endOn.split('-').map(Number);
  const back = kind === 'farm' ? 12 : 3;
  const ty = y + Math.floor((m - 1 - back) / 12), tm = ((m - 1 - back) % 12 + 12) % 12 + 1;
  const last = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
  return `${ty}-${String(tm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

/** Bokföring av ett års avgift. Betalt före årets början = förskott som periodiseras när året börjar. */
export function yearLines(o: { direction: Direction; kind: Kind; net: number; prepaid: boolean; bank: number }) {
  const vat = Math.round(o.net * vatPct(o.kind) / 100);
  const target = o.prepaid ? (o.direction === 'out' ? ACCOUNTS.prepaidIncome : ACCOUNTS.prepaidCost) : account(o.direction, o.kind);
  const lines = o.direction === 'out'
    ? [{ account: o.bank, amount: o.net + vat }, { account: target, amount: -o.net }, ...(vat ? [{ account: ACCOUNTS.outVat, amount: -vat }] : [])]
    : [{ account: target, amount: o.net }, ...(vat ? [{ account: ACCOUNTS.inVat, amount: vat }] : []), { account: o.bank, amount: -(o.net + vat) }];
  return { lines, vat };
}

export function account(direction: Direction, kind: Kind) {
  if (direction === 'out') return kind === 'hunting' ? ACCOUNTS.hunting : ACCOUNTS.income;
  return kind === 'hunting' ? ACCOUNTS.huntingCost : ACCOUNTS.cost;
}

/** Upplösning av förskottet när avtalsåret börjar */
export function periodizeLines(direction: Direction, kind: Kind, net: number) {
  return direction === 'out'
    ? [{ account: ACCOUNTS.prepaidIncome, amount: net }, { account: account(direction, kind), amount: -net }]
    : [{ account: account(direction, kind), amount: net }, { account: ACCOUNTS.prepaidCost, amount: -net }];
}

/** Avtalsår som ska bokas: år som avtalet omfattar */
export function years(startOn: string, endOn: string) {
  const out: number[] = [];
  for (let y = Number(startOn.slice(0, 4)); y <= Number(endOn.slice(0, 4)); y++) out.push(y);
  return out;
}
