import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { date, int, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, rental, rentalLines, screeningLines, weekEnd, weekStart } from '@/lib/cinema';

const NAMES: Record<number, string> = { [ACCOUNTS.tickets]: 'Biljettintäkter, 6 % moms', [ACCOUNTS.kiosk12]: 'Kioskförsäljning livsmedel, 12 % moms', [ACCOUNTS.kiosk25]: 'Kioskförsäljning övrigt, 25 % moms',
  [ACCOUNTS.vat6]: 'Utgående moms 6 %', [ACCOUNTS.vat12]: 'Utgående moms 12 %', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.rental]: 'Filmhyra', [ACCOUNTS.inVat]: 'Ingående moms', [ACCOUNTS.payable]: 'Leverantörsskulder' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amountOf = (input: Record<string, unknown>, k: string, label: string) => { const s = str(input, k); if (!s) return 0; const a = parseAmount(s); if (a == null || a < 0) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const pctOf = (input: Record<string, unknown>) => { const n = Number(str(input, 'rental_pct').replace(',', '.')); if (!Number.isFinite(n) || n < 0 || n > 100) throw new ValidationError('Filmhyra 0–100 %'); return Math.round(n * 100) / 100; };

type Film = { id: number; title: string; distributor: string; rental_pct: number; min_guarantee: number };

export async function overview(companyId: number) {
  const [films, weeks, settled] = await Promise.all([
    sql<Film[]>`SELECT id, title, distributor, rental_pct::float8 AS rental_pct, min_guarantee::float8 AS min_guarantee FROM cinema_films WHERE company_id = ${companyId} ORDER BY created_at DESC, id DESC`,
    sql<{ film_id: number; week_start: string; screenings: number; tickets: number; ticket_net: number; kiosk: number }[]>`SELECT film_id, to_char(date_trunc('week', day),'YYYY-MM-DD') AS week_start, count(*)::int AS screenings, sum(tickets)::int AS tickets,
      sum(ticket_net)::float8 AS ticket_net, sum(kiosk12 + kiosk25)::float8 AS kiosk FROM cinema_screenings WHERE company_id = ${companyId} GROUP BY film_id, date_trunc('week', day) ORDER BY 2 DESC`,
    sql<{ film_id: number; week_start: string; rental: number; vat: number }[]>`SELECT film_id, to_char(week_start,'YYYY-MM-DD') AS week_start, rental::float8 AS rental, vat::float8 AS vat FROM cinema_settlements WHERE company_id = ${companyId}`,
  ]);
  const t = today();
  return {
    films: films.map((f) => ({ ...f, weeks: weeks.filter((w) => w.film_id === f.id).map((w) => {
      const s = settled.find((x) => x.film_id === f.id && x.week_start === w.week_start);
      const ended = weekEnd(w.week_start) < t;
      return { ...w, ended, settled: s ?? null, rental: s ? s.rental : rental({ ticketNet: w.ticket_net, pct: f.rental_pct, minGuarantee: f.min_guarantee, screenings: w.screenings }), due: ended && !s };
    }) })),
  };
}

export async function addFilm(actor: Actor, input: Record<string, unknown>) {
  const title = str(input, 'title', { required: true, label: 'Titel', max: 200 });
  const distributor = str(input, 'distributor', { required: true, label: 'Distributör', max: 200 });
  const pct = pctOf(input), min = amountOf(input, 'min_guarantee', 'minimigaranti');
  const [r] = await sql<{ id: number }[]>`INSERT INTO cinema_films (company_id, title, distributor, rental_pct, min_guarantee) VALUES (${actor.companyId}, ${title}, ${distributor}, ${pct}, ${min}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'cinema_film', r.id, { pct, min });
}

const weekLock = (tx: Tx, filmId: number, monday: string) => tx`SELECT pg_advisory_xact_lock(hashtext(${`cinema:${filmId}:${monday}`}))`;

/** Föreställning: biljetter och kiosk bokförs per dag och film */
export async function addScreening(actor: Actor, filmId: number, input: Record<string, unknown>) {
  const d = date(input, 'day', 'Datum');
  if (d > today()) throw new ValidationError('Föreställningen kan inte ligga i framtiden');
  const tickets = int(input, 'tickets', 'Antal biljetter');
  if (tickets < 0 || tickets > 100000) throw new ValidationError('Ogiltigt antal biljetter');
  const ticketGross = amountOf(input, 'ticket_gross', 'biljetter'), k12 = amountOf(input, 'kiosk12', 'kiosk 12 %'), k25 = amountOf(input, 'kiosk25', 'kiosk 25 %');
  if (ticketGross + k12 + k25 <= 0) throw new ValidationError('Ange biljettintäkter eller kiosk');
  if (tickets === 0 && ticketGross > 0) throw new ValidationError('Biljettintäkt utan sålda biljetter');
  const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [f] = await tx<Film[]>`SELECT id, title FROM cinema_films WHERE id = ${filmId} AND company_id = ${actor.companyId}`;
    if (!f) throw new NotFoundError('Filmen');
    const monday = weekStart(d);
    await weekLock(tx, filmId, monday);
    const done = await tx`SELECT 1 FROM cinema_settlements WHERE film_id = ${filmId} AND week_start = ${monday}`;
    if (done.length) throw new ConflictError('Veckan är redan avräknad mot distributören');
    const r = screeningLines({ tickets: ticketGross, kiosk12: k12, kiosk25: k25, bank });
    const [s] = await tx<{ id: number }[]>`INSERT INTO cinema_screenings (company_id, film_id, day, tickets, ticket_gross, ticket_net, kiosk12, kiosk25) VALUES (${actor.companyId}, ${filmId}, ${d}, ${tickets}, ${ticketGross}, ${r.ticketNet}, ${k12}, ${k25}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `${f.title} ${d}: ${tickets} biljetter`, lines: fromSigned(r.lines), sourceType: 'cinema_screening', sourceId: s.id });
    await tx`UPDATE cinema_screenings SET voucher_id = ${v.id} WHERE id = ${s.id}`;
    await auditBy(tx, actor, 'create', 'cinema_screening', s.id, { total: r.total });
    return r;
  });
}

/** Veckoavräkning mot distributören */
export async function settle(actor: Actor, filmId: number, input: Record<string, unknown>) {
  const monday = date(input, 'week_start', 'Vecka');
  if (weekStart(monday) !== monday) throw new ValidationError('Veckan ska börja på en måndag');
  const end = weekEnd(monday);
  if (end >= today()) throw new ValidationError('Veckan är inte slut än');
  return sql.begin(async (tx) => {
    const [f] = await tx<Film[]>`SELECT id, title, distributor, rental_pct::float8 AS rental_pct, min_guarantee::float8 AS min_guarantee FROM cinema_films WHERE id = ${filmId} AND company_id = ${actor.companyId}`;
    if (!f) throw new NotFoundError('Filmen');
    await weekLock(tx, filmId, monday);
    const [w] = await tx<{ n: number; net: number }[]>`SELECT count(*)::int AS n, coalesce(sum(ticket_net),0)::float8 AS net FROM cinema_screenings WHERE film_id = ${filmId} AND day BETWEEN ${monday} AND ${end}`;
    if (!w.n) throw new ValidationError('Inga föreställningar den veckan');
    const amount = rental({ ticketNet: w.net, pct: f.rental_pct, minGuarantee: f.min_guarantee, screenings: w.n });
    const r = rentalLines(amount);
    const ins = await tx<{ id: number }[]>`INSERT INTO cinema_settlements (company_id, film_id, week_start, ticket_net, rental, vat) VALUES (${actor.companyId}, ${filmId}, ${monday}, ${w.net}, ${amount}, ${r.vat}) ON CONFLICT (film_id, week_start) DO NOTHING RETURNING id`;
    if (!ins.length) throw new ConflictError('Veckan är redan avräknad');
    if (amount > 0) {
      await ensure(tx, actor.companyId, r.lines);
      const v = await createVoucher(tx, { actor, date: end, description: `Filmhyra ${f.title} v. ${monday} till ${f.distributor}`, lines: fromSigned(r.lines), sourceType: 'cinema_settlement', sourceId: ins[0].id });
      await tx`UPDATE cinema_settlements SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    }
    await auditBy(tx, actor, 'settle', 'cinema_film', filmId, { week: monday, rental: amount });
    return { rental: amount, vat: r.vat };
  });
}

/** Att göra: avslutade veckor med föreställningar som inte avräknats */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM (SELECT DISTINCT s.film_id, date_trunc('week', s.day)::date AS w FROM cinema_screenings s WHERE s.company_id = ${companyId}) x
    WHERE x.w + 6 < ${today()}::date AND NOT EXISTS (SELECT 1 FROM cinema_settlements c WHERE c.film_id = x.film_id AND c.week_start = x.w)`;
  return r.n;
}
