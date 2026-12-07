// Installationsfirma, el och VVS (ren logik). Belopp i öre.
// Serviceordrar samlar timmar, material och resor. Jourtimmar har påslag. Material säljs till inköpspris plus påslag.
// Privatpersoner får ROT-avdrag på arbetet (30 % av arbetskostnaden inkl. moms); byggföretag faktureras med omvänd byggmoms.
export const ACCOUNTS = { labour: 3134, material: 3135, builder: 3231, wip: 1475, wipChange: 3943, rot: 1513, vat25: 2611, receivable: 1510 } as const;
export const ON_CALL_PCT = 50;
export const STALE_DAYS = 30;
export type Kind = 'private' | 'builder' | 'business';
export const KINDS: Record<Kind, string> = { private: 'Privatperson (ROT)', builder: 'Byggföretag (omvänd byggmoms)', business: 'Företag' };

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
export type Line = { kind: 'hours' | 'material' | 'travel'; qty: number; amount: number; on_call: boolean };

/** Ordersumma exkl. moms: arbete (timmar × pris, jour med påslag), material med påslag och resor */
export function totals(lines: Line[], rate: number, markupPct: number) {
  let labour = 0, material = 0, travel = 0;
  for (const l of lines) {
    if (l.kind === 'hours') labour += Math.round(l.qty * rate * (l.on_call ? 100 + ON_CALL_PCT : 100) / 100);
    else if (l.kind === 'material') material += Math.round(l.amount * (100 + markupPct) / 100);
    else travel += l.amount;
  }
  return { labour, material, travel, net: labour + material + travel };
}

/** Fakturaraderna. rotCap: hur mycket ROT som finns kvar för kunden i år (öre) */
export function invoiceLines(kind: Kind, t: { labour: number; material: number; travel: number; net: number }, rotCap: number) {
  if (kind === 'builder') return { vat: 0, rot: 0, gross: t.net, lines: nz([{ account: ACCOUNTS.receivable, amount: t.net }, { account: ACCOUNTS.builder, amount: -t.net }]) };
  const vat = Math.round(t.net * 25 / 100), gross = t.net + vat;
  // ROT gäller bara arbetskostnaden (inte material eller resor), avrundat nedåt till hela kronor
  const labourGross = t.labour + Math.round(t.labour * 25 / 100);
  const rot = kind === 'private' ? Math.min(Math.floor(labourGross * 30 / 100 / 100) * 100, Math.max(0, Math.floor(rotCap / 100) * 100)) : 0;
  return { vat, rot, gross, lines: nz([{ account: ACCOUNTS.receivable, amount: gross - rot }, { account: ACCOUNTS.rot, amount: rot }, { account: ACCOUNTS.labour, amount: -(t.labour + t.travel) },
    { account: ACCOUNTS.material, amount: -t.material }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
/** Värdering av pågående arbeten: ändringen mot förra värderingen bokas */
export const wipLines = (delta: number): L[] => nz([{ account: ACCOUNTS.wip, amount: delta }, { account: ACCOUNTS.wipChange, amount: -delta }]);
