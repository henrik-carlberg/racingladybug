import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { kr } from '@/lib/format';
import { BONUS_SOURCES, KIND_LABELS, PURPOSE_LABELS, REPAYMENT_ACCOUNT, capitalChangeLines, proRata, validateChange, type CapitalChangeKind, type ReductionPurpose } from '@/lib/capital-change';
import { event, getRegister, syncOwners } from './shares';
import { bool, date, int, optInt, str } from './input';
import type { Actor } from './actor';

const ownerOnly = (a: Actor) => { if (a.role !== 'owner') throw new ValidationError('Bara ägaren kan ändra aktiekapitalet'); };

async function balances(db: Tx | typeof sql, companyId: number) {
  const [b] = await db<{ free: number; reval: number }[]>`SELECT
      COALESCE(-SUM(l.debit - l.credit) FILTER (WHERE l.account_number BETWEEN 2090 AND 2099), 0)::float8 AS free,
      COALESCE(-SUM(l.debit - l.credit) FILTER (WHERE l.account_number = 2085), 0)::float8 AS reval
    FROM voucher_lines l JOIN vouchers v ON v.id = l.voucher_id WHERE v.company_id = ${companyId}`;
  return b;
}

type Row = { id: number; kind: CapitalChangeKind; decided_on: string; amount: number; new_shares: number; share_class: 'A' | 'B'; source_account: number | null; purpose: ReductionPurpose | null;
  holder_name: string; holder_id: string; asset_account: number | null; asset_text: string; asset_value: number | null; valuation_note: string; minutes_done: boolean; filed_on: string | null;
  status: string; registered_on: string | null; voucher_id: number | null };
const COLS = sql`id, kind, to_char(decided_on,'YYYY-MM-DD') AS decided_on, amount::float8 AS amount, new_shares, share_class, source_account, purpose, holder_name, holder_id, asset_account, asset_text,
  asset_value::float8 AS asset_value, valuation_note, minutes_done, to_char(filed_on,'YYYY-MM-DD') AS filed_on, status, to_char(registered_on,'YYYY-MM-DD') AS registered_on, voucher_id`;

export async function overview(companyId: number) {
  const [reg, rows, bal] = await Promise.all([
    getRegister(companyId),
    sql<Row[]>`SELECT ${COLS} FROM share_capital_changes WHERE company_id = ${companyId} ORDER BY decided_on DESC, id DESC`,
    balances(sql, companyId),
  ]);
  const list = rows.map((r) => {
    const steps = [
      { key: 'minutes', label: 'Stämmoprotokoll upprättat och justerat', done: r.minutes_done },
      { key: 'filed', label: 'Anmält till Bolagsverket', done: !!r.filed_on },
      { key: 'registered', label: 'Registrerat och bokfört', done: r.status === 'registered' },
    ];
    return { ...r, label: KIND_LABELS[r.kind], purposeLabel: r.purpose ? PURPOSE_LABELS[r.purpose] : null, steps,
      lines: capitalChangeLines({ kind: r.kind, amount: r.amount, sourceAccount: r.source_account, purpose: r.purpose, assetAccount: r.asset_account, assetValue: r.asset_value }) };
  });
  return { register: reg, free: bal.free, revaluation: bal.reval, rows: list };
}

export async function decide(actor: Actor, input: Record<string, unknown>) {
  ownerOnly(actor);
  const kind = str(input, 'kind') as CapitalChangeKind;
  if (!(kind in KIND_LABELS)) throw new ValidationError('Ogiltig typ av ändring');
  const amount = parseAmount(str(input, 'amount'));
  if (amount == null || amount <= 0) throw new ValidationError('Ange beloppet som aktiekapitalet ändras med');
  const decidedOn = date(input, 'decided_on', 'Beslutsdatum');
  const newShares = optInt(input, 'new_shares', 'Antal nya aktier') ?? 0;
  if (newShares < 0) throw new ValidationError('Antal nya aktier kan inte vara negativt');
  const shareClass = str(input, 'share_class') === 'A' ? 'A' : 'B';
  const o = await overview(actor.companyId);
  const reg = o.register.settings;
  if (!reg) throw new ValidationError('Lägg upp aktieboken först');
  let sourceAccount: number | null = null, purpose: ReductionPurpose | null = null, assetAccount: number | null = null, assetValue: number | null = null;
  if (kind === 'bonus') {
    sourceAccount = int(input, 'source_account', 'Källa');
    if (!(sourceAccount in BONUS_SOURCES)) throw new ValidationError('Fondemission görs från balanserat resultat (2091) eller uppskrivningsfond (2085)');
    if (newShares && !proRata(o.register.holders.map((h) => ({ name: h.name, shares: h.shares })), newShares)) throw new ValidationError('De nya aktierna går inte att fördela jämnt i förhållande till innehaven');
  }
  if (kind === 'reduction') {
    purpose = str(input, 'purpose') as ReductionPurpose;
    if (!(purpose in PURPOSE_LABELS)) throw new ValidationError('Välj ändamål för minskningen');
  }
  if (kind === 'in_kind') {
    assetAccount = int(input, 'asset_account', 'Tillgångskonto');
    if (assetAccount < 1000 || assetAccount > 1499) throw new ValidationError('Apportegendomen ska bokas på ett tillgångskonto (1000–1499)');
    assetValue = parseAmount(str(input, 'asset_value'));
    if (!str(input, 'holder_name')) throw new ValidationError('Ange vem som tecknar aktierna');
    if (!str(input, 'asset_text')) throw new ValidationError('Beskriv apportegendomen');
  }
  const free = kind === 'bonus' && sourceAccount === 2085 ? o.revaluation : o.free;
  const errs = validateChange({ kind, amount, newShares, freeEquity: free, shareCapital: reg.share_capital, totalShares: reg.total_shares, assetValue });
  if (errs.length) throw new ValidationError(errs.join('. '));
  const [r] = await sql<{ id: number }[]>`INSERT INTO share_capital_changes (company_id, kind, decided_on, amount, new_shares, share_class, source_account, purpose, holder_name, holder_id, asset_account, asset_text, asset_value, valuation_note)
    VALUES (${actor.companyId}, ${kind}, ${decidedOn}, ${amount}, ${newShares}, ${shareClass}, ${sourceAccount}, ${purpose}, ${str(input, 'holder_name', { max: 200 })}, ${str(input, 'holder_id', { max: 20 })},
      ${assetAccount}, ${str(input, 'asset_text', { max: 300 })}, ${assetValue}, ${str(input, 'valuation_note', { max: 1000 })}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'share_capital_change', r.id, { kind, amount });
  return r.id;
}

export async function updateSteps(actor: Actor, id: number, input: Record<string, unknown>) {
  ownerOnly(actor);
  const filed = date(input, 'filed_on', 'Anmält', false) || null;
  const r = await sql`UPDATE share_capital_changes SET minutes_done = ${bool(input, 'minutes_done')}, filed_on = ${filed}
    WHERE id = ${id} AND company_id = ${actor.companyId} AND status = 'decided' RETURNING id`;
  if (!r.length) throw new NotFoundError('Beslutet');
  await auditBy(sql, actor, 'steps', 'share_capital_change', id, { filed });
}

/** Bolagsverket har registrerat ändringen: bokför och uppdatera aktieboken */
export async function register(actor: Actor, id: number, input: Record<string, unknown>) {
  ownerOnly(actor);
  const d = date(input, 'registered_on', 'Registreringsdatum');
  return sql.begin(async (tx) => {
    const [c] = await tx<Row[]>`SELECT ${COLS} FROM share_capital_changes WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!c) throw new NotFoundError('Beslutet');
    if (c.status !== 'decided') throw new ConflictError('Ändringen är redan registrerad');
    if (!c.minutes_done || !c.filed_on) throw new ValidationError('Bocka av stämmoprotokollet och anmälan till Bolagsverket först');
    const [s] = await tx<{ share_capital: number; total_shares: number }[]>`SELECT share_capital::float8 AS share_capital, total_shares FROM share_settings WHERE company_id = ${actor.companyId} FOR UPDATE`;
    if (!s) throw new ValidationError('Lägg upp aktieboken först');
    const bal = await balances(tx, actor.companyId);
    const errs = validateChange({ kind: c.kind, amount: c.amount, newShares: c.new_shares, freeEquity: c.kind === 'bonus' && c.source_account === 2085 ? bal.reval : bal.free, shareCapital: s.share_capital, totalShares: s.total_shares, assetValue: c.asset_value });
    if (errs.length) throw new ValidationError(errs.join('. '));
    const lines = capitalChangeLines({ kind: c.kind, amount: c.amount, sourceAccount: c.source_account, purpose: c.purpose, assetAccount: c.asset_account, assetValue: c.asset_value });
    if (c.kind === 'reduction' && c.purpose === 'repayment') await tx`INSERT INTO accounts (company_id, number, name) VALUES (${actor.companyId}, ${REPAYMENT_ACCOUNT}, 'Skulder till aktieägare') ON CONFLICT DO NOTHING`;
    for (const l of lines) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${actor.companyId}, ${l.account}, ${`Konto ${l.account}`}) ON CONFLICT DO NOTHING`;
    const v = await createVoucher(tx, { actor, date: d, description: `${KIND_LABELS[c.kind]} beslutad ${c.decided_on}, registrerad hos Bolagsverket`, lines: fromSigned(lines), sourceType: 'share_capital_change', sourceId: id });
    const [{ max }] = await tx<{ max: number }[]>`SELECT COALESCE(max(to_no), 0)::int AS max FROM share_holdings WHERE company_id = ${actor.companyId}`;
    let next = max + 1;
    const give = async (name: string, holderId: string, address: string, n: number) => {
      await tx`INSERT INTO share_holdings (company_id, holder_name, holder_id, address, share_class, from_no, to_no, acquired_on) VALUES (${actor.companyId}, ${name}, ${holderId}, ${address}, ${c.share_class}, ${next}, ${next + n - 1}, ${d})`;
      next += n;
    };
    if (c.kind === 'bonus' && c.new_shares) {
      const holders = await tx<{ holder_name: string; holder_id: string; address: string; shares: number }[]>`SELECT holder_name, max(holder_id) AS holder_id, max(address) AS address, sum(to_no - from_no + 1)::int AS shares
        FROM share_holdings WHERE company_id = ${actor.companyId} GROUP BY holder_name ORDER BY holder_name`;
      const split = proRata(holders.map((h) => ({ name: h.holder_name, shares: h.shares })), c.new_shares);
      if (!split) throw new ValidationError('De nya aktierna går inte att fördela jämnt i förhållande till innehaven');
      for (const p of split) { const h = holders.find((x) => x.holder_name === p.name)!; if (p.shares) await give(h.holder_name, h.holder_id, h.address, p.shares); }
    }
    if (c.kind === 'in_kind') await give(c.holder_name, c.holder_id, '', c.new_shares);
    const delta = c.kind === 'reduction' ? -c.amount : c.amount;
    const sharesDelta = c.kind === 'reduction' ? 0 : c.new_shares;
    await tx`UPDATE share_settings SET share_capital = share_capital + ${delta}, total_shares = total_shares + ${sharesDelta}, updated_at = now() WHERE company_id = ${actor.companyId}`;
    await tx`UPDATE share_capital_changes SET status = 'registered', registered_on = ${d}, voucher_id = ${v.id} WHERE id = ${id}`;
    const text = c.kind === 'reduction' ? `${KIND_LABELS[c.kind]} med ${kr(c.amount)} kr (${PURPOSE_LABELS[c.purpose!].toLowerCase()}) registrerad`
      : `${KIND_LABELS[c.kind]} registrerad: aktiekapitalet ökat med ${kr(c.amount)} kr${sharesDelta ? `, ${sharesDelta} nya aktier (nr ${max + 1}–${next - 1})` : ''}`;
    await event(tx, actor, c.kind, d, text, { change: id });
    await syncOwners(tx, actor.companyId);
    await auditBy(tx, actor, 'register', 'share_capital_change', id, { voucher: v.id });
    return v.id;
  });
}
