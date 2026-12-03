import 'server-only';
import { sql } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { ASSET_CATEGORIES, periodOf } from '@/lib/assets';
import { effectiveLife, leaseMonths, leaseState } from '@/lib/leasehold';
import { disposeAsset, ensureAccounts } from './assets';
import { date, int, optInt, str } from './input';
import type { Actor } from './actor';

const CAT = 'annans_fastighet' as const;

export async function overview(companyId: number) {
  const rows = await sql<{ id: number; asset_id: number; premises: string; landlord: string; lease_end: string; planned_months: number; name: string; cost: number; life_months: number;
    dep_start: string; status: string; booked: number }[]>`
    SELECT l.id, l.asset_id, l.premises, l.landlord, to_char(l.lease_end,'YYYY-MM-DD') AS lease_end, l.planned_months, a.name, a.cost::float8 AS cost, a.life_months,
      to_char(a.dep_start,'YYYY-MM-DD') AS dep_start, a.status, COALESCE((SELECT SUM(amount) FROM asset_depreciations d WHERE d.asset_id = a.id), 0)::float8 AS booked
    FROM leasehold_improvements l JOIN assets a ON a.id = l.asset_id WHERE l.company_id = ${companyId} ORDER BY l.lease_end, l.id`;
  const t = today();
  const list = rows.map((r) => {
    const bookValue = r.status === 'active' ? r.cost - r.booked : 0;
    return { ...r, bookValue, monthly: Math.floor(r.cost / r.life_months), state: r.status === 'active' ? leaseState({ lifeMonths: r.life_months, depStart: r.dep_start, leaseEnd: r.lease_end, bookValue, today: t }) : 'ok' as const };
  });
  return { rows: list, bookValue: list.reduce((s, r) => s + r.bookValue, 0), attention: list.filter((r) => r.state === 'ended' || r.state === 'mismatch' || r.state === 'ends_soon').length, account: ASSET_CATEGORIES[CAT] };
}

export async function register(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Benämning', max: 200 });
  const premises = str(input, 'premises', { required: true, label: 'Lokal', max: 200 });
  const acquired = date(input, 'acquired_on', 'Färdigställd');
  const leaseEnd = date(input, 'lease_end', 'Hyresavtalet löper till');
  if (leaseEnd <= acquired) throw new ValidationError('Hyresavtalet måste löpa längre än färdigställandet');
  const cost = parseAmount(str(input, 'cost'));
  if (cost == null || cost <= 0) throw new ValidationError('Ange utgiften exkl. moms');
  const planned = optInt(input, 'planned_months', 'Nyttjandeperiod') ?? ASSET_CATEGORIES[CAT].life;
  if (planned < 1 || planned > 1200) throw new ValidationError('Nyttjandeperioden ska vara 1–1200 månader');
  const depStart = `${periodOf(acquired)}-01`;
  const life = effectiveLife(planned, depStart, leaseEnd);
  return sql.begin(async (tx) => {
    await ensureAccounts(tx, actor.companyId, CAT);
    const c = ASSET_CATEGORIES[CAT];
    const [a] = await tx<{ id: number }[]>`INSERT INTO assets (company_id, name, category, asset_account, acc_dep_account, dep_account, acquired_on, cost, residual, life_months, dep_start, notes, created_by)
      VALUES (${actor.companyId}, ${name}, ${CAT}, ${c.asset}, ${c.accDep}, ${c.dep}, ${acquired}, ${cost}, 0, ${life}, ${depStart}, ${`Hyresgästanpassning ${premises}`}, ${actor.userId}) RETURNING id`;
    await tx`INSERT INTO leasehold_improvements (company_id, asset_id, premises, landlord, lease_end, planned_months)
      VALUES (${actor.companyId}, ${a.id}, ${premises}, ${str(input, 'landlord', { max: 200 })}, ${leaseEnd}, ${planned})`;
    await auditBy(tx, actor, 'create', 'leasehold_improvement', a.id, { cost, life, leaseEnd });
    return { assetId: a.id, life, capped: life < planned };
  });
}

/** Nytt slutdatum för hyresavtalet (förlängning eller uppsägning): avskrivningstiden räknas om */
export async function changeLease(actor: Actor, id: number, input: Record<string, unknown>) {
  const leaseEnd = date(input, 'lease_end', 'Hyresavtalet löper till');
  return sql.begin(async (tx) => {
    const [l] = await tx<{ asset_id: number; planned_months: number; dep_start: string; status: string; life_months: number; booked_months: number }[]>`
      SELECT l.asset_id, l.planned_months, to_char(a.dep_start,'YYYY-MM-DD') AS dep_start, a.status, a.life_months,
        (SELECT count(*) FROM asset_depreciations d WHERE d.asset_id = a.id)::int AS booked_months
      FROM leasehold_improvements l JOIN assets a ON a.id = l.asset_id WHERE l.id = ${id} AND l.company_id = ${actor.companyId} FOR UPDATE OF l, a`;
    if (!l) throw new NotFoundError('Hyresgästanpassningen');
    if (l.status !== 'active') throw new ConflictError('Tillgången är redan utrangerad');
    const life = effectiveLife(l.planned_months, l.dep_start, leaseEnd);
    // Planen räknar lika delar av anskaffningsvärdet per månad – ändrad tid efter bokförda månader skulle ge för mycket eller för lite avskrivet
    if (l.booked_months > 0 && life !== l.life_months) throw new ValidationError(`Det finns redan ${l.booked_months} bokförda avskrivningsmånader – avskrivningstiden kan inte ändras i efterhand. Utrangera resten när avtalet upphör`);
    await tx`UPDATE leasehold_improvements SET lease_end = ${leaseEnd} WHERE id = ${id}`;
    await tx`UPDATE assets SET life_months = ${life} WHERE id = ${l.asset_id}`;
    await auditBy(tx, actor, 'change_lease', 'leasehold_improvement', id, { leaseEnd, life });
    return { life, months: leaseMonths(l.dep_start, leaseEnd) };
  });
}

/** Avtalet har upphört: kvarvarande värde skrivs ned som utrangering */
export async function endLease(actor: Actor, id: number, input: Record<string, unknown>) {
  const [l] = await sql<{ asset_id: number }[]>`SELECT asset_id FROM leasehold_improvements WHERE id = ${id} AND company_id = ${actor.companyId}`;
  if (!l) throw new NotFoundError('Hyresgästanpassningen');
  return disposeAsset(actor, l.asset_id, { date: date(input, 'date', 'Datum'), price: '0' });
}

