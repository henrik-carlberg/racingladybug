import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { date, int, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, dayLines, margin, settleLines } from '@/lib/pharmacy';
import { prevMonth } from '@/lib/schools';

const monthOk = (m: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
const NAMES: Record<number, string> = { [ACCOUNTS.rx]: 'Receptbelagda läkemedel (momsfria med avdragsrätt)', [ACCOUNTS.otc]: 'Receptfria läkemedel, 25 % moms', [ACCOUNTS.goods]: 'Handelsvaror apotek, 25 % moms', [ACCOUNTS.outVat]: 'Utgående moms 25 %', [ACCOUNTS.region]: 'Fordran regionen (högkostnadsskyddet)' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string) => { if (!str(input, k)) return 0; const v = parseAmount(str(input, k)); if (v == null || v < 0) throw new ValidationError('Ogiltigt belopp'); return v; };

type Day = { id: number; day: string; rx_patient: number; rx_region: number; otc: number; goods: number; rx_cost: number; otc_cost: number; goods_cost: number; voucher_id: number | null };

const regionFor = async (db: Tx | typeof sql, companyId: number, period: string) => {
  const [r] = await db<{ s: number }[]>`SELECT COALESCE(sum(rx_region), 0)::float8 AS s FROM pharmacy_days WHERE company_id = ${companyId} AND to_char(day,'YYYY-MM') = ${period}`;
  return r.s;
};

export async function overview(companyId: number, month: string) {
  if (!monthOk(month)) throw new ValidationError('Ogiltig månad');
  const [days, settlements] = await Promise.all([
    sql<Day[]>`SELECT id, to_char(day,'YYYY-MM-DD') AS day, rx_patient::float8 AS rx_patient, rx_region::float8 AS rx_region, otc::float8 AS otc, goods::float8 AS goods, rx_cost::float8 AS rx_cost, otc_cost::float8 AS otc_cost, goods_cost::float8 AS goods_cost, voucher_id
      FROM pharmacy_days WHERE company_id = ${companyId} AND to_char(day,'YYYY-MM') = ${month} ORDER BY day DESC`,
    sql<{ period: string; expected: number; amount: number; paid_on: string; voucher_id: number | null }[]>`SELECT period, expected::float8 AS expected, amount::float8 AS amount, to_char(paid_on,'YYYY-MM-DD') AS paid_on, voucher_id FROM pharmacy_settlements WHERE company_id = ${companyId} ORDER BY period DESC LIMIT 24`,
  ]);
  const s = days.reduce((a, d) => ({ rx: a.rx + d.rx_patient + d.rx_region, region: a.region + d.rx_region, otc: a.otc + d.otc - Math.round(d.otc * 20 / 100), goods: a.goods + d.goods - Math.round(d.goods * 20 / 100),
    rxCost: a.rxCost + d.rx_cost, otcCost: a.otcCost + d.otc_cost, goodsCost: a.goodsCost + d.goods_cost }), { rx: 0, region: 0, otc: 0, goods: 0, rxCost: 0, otcCost: 0, goodsCost: 0 });
  const [rec] = await sql<{ b: number }[]>`SELECT COALESCE(sum(l.debit - l.credit), 0)::float8 AS b FROM voucher_lines l JOIN vouchers v ON v.id = l.voucher_id WHERE v.company_id = ${companyId} AND l.account_number = ${ACCOUNTS.region}`;
  return {
    days, settlements, regionDue: s.region, receivable: rec?.b ?? 0, settled: settlements.find((x) => x.period === month) ?? null,
    groups: [{ key: 'rx', label: 'Receptbelagt', revenue: s.rx, ...margin(s.rx, s.rxCost) }, { key: 'otc', label: 'Receptfritt', revenue: s.otc, ...margin(s.otc, s.otcCost) }, { key: 'goods', label: 'Handelsvaror', revenue: s.goods, ...margin(s.goods, s.goodsCost) }],
  };
}

/** Dagskassa: kundens betalningar till bank, regionens del som fordran */
export async function bookDay(actor: Actor, input: Record<string, unknown>) {
  const d = date(input, 'day', 'Datum');
  const o = { rxPatient: amt(input, 'rx_patient'), rxRegion: amt(input, 'rx_region'), otc: amt(input, 'otc'), goods: amt(input, 'goods') };
  const costs = { rx: amt(input, 'rx_cost'), otc: amt(input, 'otc_cost'), goods: amt(input, 'goods_cost') };
  if (!o.rxPatient && !o.rxRegion && !o.otc && !o.goods) throw new ValidationError('Ange dagens försäljning');
  const bank = bankOf(input);
  const r = dayLines({ ...o, bank });
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${`pharmacy:${actor.companyId}:${d.slice(0, 7)}`}))`;
    const [done] = await tx`SELECT 1 FROM pharmacy_settlements WHERE company_id = ${actor.companyId} AND period = ${d.slice(0, 7)}`;
    if (done) throw new ConflictError('Månaden är redan avräknad mot regionen');
    const ins = await tx<{ id: number }[]>`INSERT INTO pharmacy_days (company_id, day, rx_patient, rx_region, otc, goods, rx_cost, otc_cost, goods_cost) VALUES (${actor.companyId}, ${d}, ${o.rxPatient}, ${o.rxRegion}, ${o.otc}, ${o.goods}, ${costs.rx}, ${costs.otc}, ${costs.goods})
      ON CONFLICT (company_id, day) DO NOTHING RETURNING id`;
    if (!ins.length) throw new ConflictError('Dagen är redan bokförd');
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Dagskassa apotek ${d}`, lines: fromSigned(r.lines), sourceType: 'pharmacy_day', sourceId: ins[0].id });
    await tx`UPDATE pharmacy_days SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    await auditBy(tx, actor, 'create', 'pharmacy_day', ins[0].id, { region: o.rxRegion, vat: r.vat });
    return { vat: r.vat, region: o.rxRegion };
  });
}

/** Regionens utbetalning för en månad stäms av mot fordran */
export async function settle(actor: Actor, input: Record<string, unknown>) {
  const period = str(input, 'period');
  if (!monthOk(period)) throw new ValidationError('Ogiltig månad');
  const amount = parseAmount(str(input, 'amount'));
  if (amount == null || amount < 0) throw new ValidationError('Ange utbetalt belopp');
  const d = date(input, 'paid_on', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${`pharmacy:${actor.companyId}:${period}`}))`;
    const expected = await regionFor(tx, actor.companyId, period);
    if (!expected) throw new ValidationError('Ingen fordran på regionen den månaden');
    const ins = await tx<{ id: number }[]>`INSERT INTO pharmacy_settlements (company_id, period, expected, amount, paid_on) VALUES (${actor.companyId}, ${period}, ${expected}, ${amount}, ${d}) ON CONFLICT (company_id, period) DO NOTHING RETURNING id`;
    if (!ins.length) throw new ConflictError('Månaden är redan avräknad');
    if (amount) {
      const lines = settleLines(amount, bank);
      await ensure(tx, actor.companyId, lines);
      const v = await createVoucher(tx, { actor, date: d, description: `Utbetalning från regionen ${period}`, lines: fromSigned(lines), sourceType: 'pharmacy_settlement', sourceId: ins[0].id });
      await tx`UPDATE pharmacy_settlements SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    }
    await auditBy(tx, actor, 'settle', 'pharmacy', actor.companyId, { period, expected, amount });
    return { expected, amount, diff: amount - expected };
  });
}

/** Att göra: förra månaden har regionens del men ingen avräkning */
export async function todoCount(companyId: number) {
  const prev = prevMonth(today().slice(0, 7));
  if (!(await regionFor(sql, companyId, prev))) return 0;
  const [r] = await sql`SELECT 1 FROM pharmacy_settlements WHERE company_id = ${companyId} AND period = ${prev}`;
  return r ? 0 : 1;
}
