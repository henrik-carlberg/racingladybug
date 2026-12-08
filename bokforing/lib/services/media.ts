import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { addDays, today } from '@/lib/format';
import type { Actor } from './actor';
import { bool, date, int, str } from './input';
import { fTaxStatus } from '@/lib/chair-rental';
import { ACCOUNTS, KINDS, PUBLISH_WARN_DAYS, adLines, feeLines, publishLines, sponsorLines, validEuVat, type Kind } from '@/lib/media';

const NAMES: Record<number, string> = { [ACCOUNTS.adsSe]: 'Annonsintäkter Sverige, 25 % moms', [ACCOUNTS.adsEu]: 'Försäljning tjänster till annat EU-land', [ACCOUNTS.adsWorld]: 'Försäljning tjänster till land utanför EU',
  [ACCOUNTS.sponsor]: 'Sponsorintäkter avsnitt', [ACCOUNTS.deferred]: 'Förutbetald sponsring', [ACCOUNTS.freelance]: 'Konsultarvoden', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.inVat]: 'Ingående moms', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
function buyer(input: Record<string, unknown>) {
  const kind = str(input, 'kind') as Kind; if (!(kind in KINDS)) throw new ValidationError('Välj var annonsören finns');
  let vatNo: string | null = null;
  if (kind === 'eu') { vatNo = str(input, 'vat_no', { max: 20 }).replace(/[\s.-]/g, '').toUpperCase(); if (!validEuVat(vatNo)) throw new ValidationError('Omvänd skattskyldighet kräver köparens momsregistreringsnummer i ett annat EU-land'); }
  return { kind, vatNo };
}

export async function overview(companyId: number) {
  const t = today(), late = addDays(t, -PUBLISH_WARN_DAYS);
  const [ads, episodes, freelancers, fees] = await Promise.all([
    sql<{ id: number; advertiser: string; kind: Kind; day: string; net: number; vat: number }[]>`SELECT id, advertiser, kind, to_char(day,'YYYY-MM-DD') AS day, net::float8 AS net, vat::float8 AS vat FROM media_ads WHERE company_id = ${companyId} ORDER BY day DESC, id DESC LIMIT 50`,
    sql<{ id: number; title: string; sponsor: string; kind: Kind; net: number; invoiced_on: string; published_on: string | null }[]>`SELECT id, title, sponsor, kind, net::float8 AS net, to_char(invoiced_on,'YYYY-MM-DD') AS invoiced_on,
      to_char(published_on,'YYYY-MM-DD') AS published_on FROM media_episodes WHERE company_id = ${companyId} AND (published_on IS NULL OR published_on >= ${addDays(t, -90)}) ORDER BY (published_on IS NULL) DESC, invoiced_on DESC, id DESC`,
    sql<{ id: number; name: string; orgnr: string; f_tax: boolean; f_tax_checked_on: string | null; vat_registered: boolean }[]>`SELECT id, name, orgnr, f_tax, to_char(f_tax_checked_on,'YYYY-MM-DD') AS f_tax_checked_on, vat_registered FROM media_freelancers WHERE company_id = ${companyId} ORDER BY name`,
    sql<{ freelancer_id: number; sum: number }[]>`SELECT freelancer_id, sum(net)::float8 AS sum FROM media_fees WHERE company_id = ${companyId} AND to_char(day,'YYYY') = ${t.slice(0, 4)} GROUP BY freelancer_id`,
  ]);
  return {
    ads, episodes: episodes.map((e) => ({ ...e, late: !e.published_on && e.invoiced_on < late })),
    freelancers: freelancers.map((f) => ({ ...f, status: fTaxStatus({ fTax: f.f_tax, checkedOn: f.f_tax_checked_on }, t), year: fees.find((x) => x.freelancer_id === f.id)?.sum ?? 0 })),
    deferred: episodes.filter((e) => !e.published_on).reduce((s, e) => s + e.net, 0),
  };
}

export async function addAd(actor: Actor, input: Record<string, unknown>) {
  const advertiser = str(input, 'advertiser', { required: true, label: 'Annonsör', max: 200 }); const b = buyer(input);
  const net = amt(input, 'net', 'beloppet exklusive moms'); const d = past(input, 'day', 'Fakturadatum');
  return sql.begin(async (tx) => {
    const r = adLines(b.kind, net);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO media_ads (company_id, advertiser, kind, vat_no, day, net, vat) VALUES (${actor.companyId}, ${advertiser}, ${b.kind}, ${b.vatNo}, ${d}, ${net}, ${r.vat}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Annons: ${advertiser}${b.kind === 'eu' ? ' (omvänd skattskyldighet)' : b.kind === 'world' ? ' (utanför EU)' : ''}`, lines: fromSigned(r.lines), sourceType: 'media_ad', sourceId: ins.id });
    await tx`UPDATE media_ads SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'create', 'media_ad', ins.id, { kind: b.kind, net });
    return r.gross;
  });
}

export async function addEpisode(actor: Actor, input: Record<string, unknown>) {
  const title = str(input, 'title', { required: true, label: 'Avsnitt', max: 200 }); const sponsor = str(input, 'sponsor', { required: true, label: 'Sponsor', max: 200 });
  const b = buyer(input); const net = amt(input, 'net', 'sponsringen exklusive moms'); const d = past(input, 'invoiced_on', 'Fakturadatum');
  return sql.begin(async (tx) => {
    const r = sponsorLines(b.kind, net);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO media_episodes (company_id, title, sponsor, kind, vat_no, net, vat, invoiced_on) VALUES (${actor.companyId}, ${title}, ${sponsor}, ${b.kind}, ${b.vatNo}, ${net}, ${r.vat}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Sponsring ${title}: ${sponsor}`, lines: fromSigned(r.lines), sourceType: 'media_sponsor', sourceId: ins.id });
    await tx`UPDATE media_episodes SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'create', 'media_episode', ins.id, { kind: b.kind, net });
    return r.gross;
  });
}

export async function publish(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Publiceringsdag');
  return sql.begin(async (tx) => {
    const [e] = await tx<{ title: string; net: number; invoiced_on: string; published_on: string | null }[]>`SELECT title, net::float8 AS net, to_char(invoiced_on,'YYYY-MM-DD') AS invoiced_on, to_char(published_on,'YYYY-MM-DD') AS published_on
      FROM media_episodes WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!e) throw new NotFoundError('Avsnittet');
    if (e.published_on) throw new ConflictError('Avsnittet är redan publicerat');
    const lines = publishLines(e.net);
    await ensure(tx, actor.companyId, lines);
    // Intäkten tas tidigast den dag fakturan bokfördes
    await createVoucher(tx, { actor, date: d < e.invoiced_on ? e.invoiced_on : d, description: `Publicerat avsnitt: ${e.title}`, lines: fromSigned(lines), sourceType: 'media_publish', sourceId: id });
    await tx`UPDATE media_episodes SET published_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'publish', 'media_episode', id, {});
    return { title: e.title, net: e.net };
  });
}

export async function addFreelancer(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Namn', max: 200 });
  const orgnr = str(input, 'orgnr', { required: true, label: 'Organisations- eller personnummer', max: 20 }).replace(/\D/g, '');
  if (!/^\d{10}$/.test(orgnr)) throw new ValidationError('Organisations- eller personnumret ska ha tio siffror');
  const fTax = bool(input, 'f_tax'), vatReg = bool(input, 'vat_registered');
  const [r] = await sql<{ id: number }[]>`INSERT INTO media_freelancers (company_id, name, orgnr, f_tax, f_tax_checked_on, vat_registered) VALUES (${actor.companyId}, ${name}, ${orgnr}, ${fTax}, ${fTax ? today() : null}, ${vatReg}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'media_freelancer', r.id, { fTax });
  return fTax;
}

export async function checkFtax(actor: Actor, id: number, input: Record<string, unknown>) {
  const fTax = bool(input, 'f_tax');
  const r = await sql`UPDATE media_freelancers SET f_tax = ${fTax}, f_tax_checked_on = ${fTax ? today() : null} WHERE id = ${id} AND company_id = ${actor.companyId}`;
  if (!r.count) throw new NotFoundError('Frilansaren');
  await auditBy(sql, actor, 'ftax', 'media_freelancer', id, { fTax });
  return fTax;
}

/** Arvode till frilansare: kräver godkänd F-skatt, annars ska ersättningen betalas som lön med skatteavdrag och arbetsgivaravgifter */
export async function payFee(actor: Actor, id: number, input: Record<string, unknown>) {
  const description = str(input, 'description', { required: true, label: 'Uppdrag', max: 200 }); const net = amt(input, 'net', 'arvodet exklusive moms');
  const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [f] = await tx<{ name: string; f_tax: boolean; f_tax_checked_on: string | null; vat_registered: boolean }[]>`SELECT name, f_tax, to_char(f_tax_checked_on,'YYYY-MM-DD') AS f_tax_checked_on, vat_registered
      FROM media_freelancers WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!f) throw new NotFoundError('Frilansaren');
    const st = fTaxStatus({ fTax: f.f_tax, checkedOn: f.f_tax_checked_on }, today());
    if (st === 'missing') throw new ValidationError(`${f.name} saknar godkänd F-skatt – betala ersättningen som lön med skatteavdrag och arbetsgivaravgifter`);
    if (st === 'recheck') throw new ValidationError(`Kontrollera ${f.name}s F-skatt igen – senaste kontrollen är äldre än ett år`);
    const r = feeLines(net, f.vat_registered, bank);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO media_fees (company_id, freelancer_id, day, description, net, vat) VALUES (${actor.companyId}, ${id}, ${d}, ${description}, ${net}, ${r.vat}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Arvode ${f.name}: ${description}`, lines: fromSigned(r.lines), sourceType: 'media_fee', sourceId: ins.id });
    await tx`UPDATE media_fees SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'fee', 'media_freelancer', id, { net });
    return net + r.vat;
  });
}

/** Att göra: sponsrade avsnitt som inte publicerats 30 dagar efter fakturan */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM media_episodes WHERE company_id = ${companyId} AND published_on IS NULL AND invoiced_on < ${addDays(today(), -PUBLISH_WARN_DAYS)}`;
  return r.n;
}
