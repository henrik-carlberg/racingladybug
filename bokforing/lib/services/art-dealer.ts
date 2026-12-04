import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { bool, date, int, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, MODE_LABELS, purchaseLines, resaleThreshold, saleLines, type Mode } from '@/lib/art-dealer';

const NAMES: Record<number, string> = { [ACCOUNTS.stock]: 'Lager konstverk (VMB)', [ACCOUNTS.cogs]: 'Inköp av varor', [ACCOUNTS.vmbBase]: 'Försäljning VMB, beskattningsunderlag', [ACCOUNTS.vmbOther]: 'Försäljning VMB, inköpsvärde',
  [ACCOUNTS.artistSales]: 'Försäljning konstverk, 12 % moms', [ACCOUNTS.vat12]: 'Utgående moms 12 %', [ACCOUNTS.commission]: 'Provision förmedlad konst', [ACCOUNTS.outVat]: 'Utgående moms 25 %',
  [ACCOUNTS.artistDebt]: 'Skuld till konstnärer (förmedlad försäljning)', [ACCOUNTS.resaleCost]: 'Följerätt', [ACCOUNTS.resaleDebt]: 'Skuld följerätt' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const money = (input: Record<string, unknown>, k: string, label: string) => { const v = parseAmount(str(input, k)); if (v == null || v <= 0) throw new ValidationError(`Ange ${label}`); return v; };

type Work = { id: number; title: string; artist: string; mode: Mode; resale: boolean; protected: boolean; commission_pct: number | null; acquired_on: string; purchase: number; sold_on: string | null; buyer: string | null; price: number | null; vat: number | null; resale_right: number | null; artist_share: number | null; sale_voucher_id: number | null; reported_on: string | null };

export async function overview(companyId: number) {
  const works = await sql<Work[]>`SELECT id, title, artist, mode, resale, protected, commission_pct::float8 AS commission_pct, to_char(acquired_on,'YYYY-MM-DD') AS acquired_on, purchase::float8 AS purchase,
      to_char(sold_on,'YYYY-MM-DD') AS sold_on, buyer, price::float8 AS price, vat::float8 AS vat, resale_right::float8 AS resale_right, artist_share::float8 AS artist_share, sale_voucher_id, to_char(reported_on,'YYYY-MM-DD') AS reported_on
    FROM art_works WHERE company_id = ${companyId} ORDER BY sold_on DESC NULLS FIRST, id DESC LIMIT 300`;
  const year = Number(today().slice(0, 4));
  const unreported = works.filter((w) => (w.resale_right ?? 0) > 0 && !w.reported_on);
  return { works: works.map((w) => ({ ...w, label: MODE_LABELS[w.mode] })), threshold: resaleThreshold(year), unreported, unreportedSum: unreported.reduce((s, w) => s + (w.resale_right ?? 0), 0) };
}

export async function addWork(actor: Actor, input: Record<string, unknown>) {
  const title = str(input, 'title', { required: true, label: 'Titel', max: 200 });
  const artist = str(input, 'artist', { required: true, label: 'Konstnär', max: 200 });
  const mode = str(input, 'mode') as Mode;
  if (!['artist', 'commission', 'own'].includes(mode)) throw new ValidationError('Välj typ av försäljning');
  const acquired = date(input, 'acquired_on', 'Datum');
  let pct: number | null = null;
  if (mode === 'commission') { pct = Number(str(input, 'commission_pct').replace(',', '.')); if (!Number.isFinite(pct) || pct <= 0 || pct >= 100) throw new ValidationError('Ange provision i procent'); pct = Math.round(pct * 100) / 100; }
  const purchase = mode === 'own' ? money(input, 'purchase', 'inköpspriset') : 0;
  const resale = mode === 'artist' ? false : mode === 'own' ? true : bool(input, 'resale');
  const prot = mode === 'artist' ? true : bool(input, 'protected');
  return sql.begin(async (tx) => {
    const [r] = await tx<{ id: number }[]>`INSERT INTO art_works (company_id, title, artist, mode, resale, protected, commission_pct, acquired_on, purchase)
      VALUES (${actor.companyId}, ${title}, ${artist}, ${mode}, ${resale}, ${prot}, ${pct}, ${acquired}, ${purchase}) RETURNING id`;
    if (mode === 'own') {
      const lines = purchaseLines(purchase, bankOf(input));
      await ensure(tx, actor.companyId, lines);
      const v = await createVoucher(tx, { actor, date: acquired, description: `Inköp konstverk: ${title} (${artist})`, lines: fromSigned(lines), sourceType: 'art_purchase', sourceId: r.id });
      await tx`UPDATE art_works SET purchase_voucher_id = ${v.id} WHERE id = ${r.id}`;
    }
    await auditBy(tx, actor, 'create', 'art_work', r.id, { mode, purchase });
    return r.id;
  });
}

export async function sellWork(actor: Actor, workId: number, input: Record<string, unknown>) {
  const price = money(input, 'price', 'priset');
  const sold = date(input, 'sold_on', 'Datum');
  const buyer = str(input, 'buyer', { label: 'Köpare', max: 200 }) || null;
  const eurRate = str(input, 'eur_rate') ? Number(str(input, 'eur_rate').replace(',', '.')) : 11;
  if (!Number.isFinite(eurRate) || eurRate < 5 || eurRate > 25) throw new ValidationError('Ogiltig eurokurs (5–25 kr per euro)');
  const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [w] = await tx<Work[]>`SELECT id, title, artist, mode, resale, protected, commission_pct::float8 AS commission_pct, to_char(acquired_on,'YYYY-MM-DD') AS acquired_on, purchase::float8 AS purchase, to_char(sold_on,'YYYY-MM-DD') AS sold_on
      FROM art_works WHERE id = ${workId} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!w) throw new NotFoundError('Verket');
    if (w.sold_on) throw new ConflictError('Verket är redan sålt');
    if (sold < w.acquired_on) throw new ValidationError('Försäljningsdatum före inköp');
    let r;
    try { r = saleLines({ mode: w.mode, price, purchase: w.purchase, commissionPct: w.commission_pct ?? 0, resale: w.resale, protected: w.protected, eurRate, year: Number(sold.slice(0, 4)), bank }); }
    catch (e) { throw new ValidationError((e as Error).message); }
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: sold, description: `Försäljning konstverk: ${w.title} (${w.artist})`, lines: fromSigned(r.lines), sourceType: 'art_sale', sourceId: w.id });
    await tx`UPDATE art_works SET sold_on = ${sold}, buyer = ${buyer}, price = ${price}, vat = ${r.vat}, resale_right = ${r.resaleRight}, artist_share = ${r.artistShare}, sale_voucher_id = ${v.id} WHERE id = ${w.id}`;
    await auditBy(tx, actor, 'sell', 'art_work', w.id, { price, vat: r.vat, resale_right: r.resaleRight });
    return { vat: r.vat, resaleRight: r.resaleRight, artistShare: r.artistShare };
  });
}

/** Följerätten redovisas och betalas till upphovsrättsorganisationen */
export async function reportResale(actor: Actor, workId: number, input: Record<string, unknown>) {
  const d = date(input, 'date', 'Datum');
  const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [w] = await tx<{ title: string; resale_right: number | null; reported_on: string | null; sold_on: string | null }[]>`SELECT title, resale_right::float8 AS resale_right, reported_on, to_char(sold_on,'YYYY-MM-DD') AS sold_on FROM art_works WHERE id = ${workId} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!w) throw new NotFoundError('Verket');
    if (!w.resale_right) throw new ValidationError('Ingen följerätt att redovisa');
    if (w.reported_on) throw new ConflictError('Följerätten är redan redovisad');
    if (w.sold_on && d < w.sold_on) throw new ValidationError('Datum före försäljningen');
    const lines = [{ account: ACCOUNTS.resaleDebt, amount: w.resale_right }, { account: bank, amount: -w.resale_right }];
    await ensure(tx, actor.companyId, lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Följerätt betald: ${w.title}`, lines: fromSigned(lines), sourceType: 'art_resale_right', sourceId: workId });
    await tx`UPDATE art_works SET reported_on = ${d}, report_voucher_id = ${v.id} WHERE id = ${workId}`;
    await auditBy(tx, actor, 'report', 'art_work', workId, { resale_right: w.resale_right });
    return w.resale_right;
  });
}

export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM art_works WHERE company_id = ${companyId} AND resale_right > 0 AND reported_on IS NULL`;
  return r.n;
}
