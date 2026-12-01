import 'server-only';
import { sql } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { formatAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { protocolHtml, summary, type Result } from '@/lib/asset-count';
import type { Actor } from './actor';
import { disposeAsset } from './assets';
import { createDocument, sendDocument } from './documents';
import { str } from './input';

type Item = { asset_id: number; tag: string; name: string; category: string; location: string; responsible: string; result: Result | null; note: string; book: number; status: string };

async function items(companyId: number, countId: number) {
  return sql<Item[]>`SELECT a.id AS asset_id, a.tag, a.name, a.category, COALESCE(NULLIF(i.location, ''), a.location) AS location, a.responsible, i.result, i.note, a.status,
      (a.cost - COALESCE((SELECT SUM(d.amount) FROM asset_depreciations d WHERE d.asset_id = a.id), 0))::float8 AS book
    FROM asset_count_items i JOIN assets a ON a.id = i.asset_id WHERE i.count_id = ${countId} AND i.company_id = ${companyId} ORDER BY a.location, a.tag, a.name`;
}

export async function overview(companyId: number, countId: number | null) {
  const counts = await sql<{ id: number; date: string; status: string; document_id: number | null }[]>`SELECT id, to_char(date,'YYYY-MM-DD') AS date, status, document_id FROM asset_counts WHERE company_id = ${companyId} ORDER BY id DESC LIMIT 20`;
  const count = counts.find((c) => c.id === countId) ?? counts.find((c) => c.status === 'open') ?? counts[0] ?? null;
  const list = count ? await items(companyId, count.id) : [];
  const assets = await sql<{ id: number; tag: string; name: string; location: string; responsible: string }[]>`SELECT id, tag, name, location, responsible FROM assets WHERE company_id = ${companyId} AND status = 'active' ORDER BY tag, name`;
  return { counts, count, items: list, summary: summary(list), assets };
}

/** Ny inventering: alla aktiva tillgångar ska kontrolleras */
export async function start(actor: Actor, input: Record<string, unknown>) {
  const [open] = await sql`SELECT 1 FROM asset_counts WHERE company_id = ${actor.companyId} AND status = 'open'`;
  if (open) throw new ConflictError('Det finns redan en pågående inventering');
  const d = String(input.date ?? '') || today();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new ValidationError('Ogiltigt datum');
  return sql.begin(async (tx) => {
    const [c] = await tx<{ id: number }[]>`INSERT INTO asset_counts ${tx({ company_id: actor.companyId, date: d, created_by: actor.userId })} RETURNING id`;
    const r = await tx`INSERT INTO asset_count_items (count_id, asset_id, company_id) SELECT ${c.id}, id, company_id FROM assets WHERE company_id = ${actor.companyId} AND status = 'active'`;
    if (!r.count) throw new ValidationError('Det finns inga aktiva tillgångar att inventera');
    await auditBy(tx, actor, 'start', 'asset_count', c.id, { assets: r.count });
    return c.id;
  });
}

async function openCount(actor: Actor, countId: number) {
  const [c] = await sql<{ status: string }[]>`SELECT status FROM asset_counts WHERE id = ${countId} AND company_id = ${actor.companyId}`;
  if (!c) throw new NotFoundError('Inventeringen');
  if (c.status !== 'open') throw new ConflictError('Inventeringen är avslutad');
}

export async function mark(actor: Actor, countId: number, assetId: number, input: Record<string, unknown>) {
  await openCount(actor, countId);
  const result = String(input.result ?? '');
  if (!['found', 'missing', 'damaged'].includes(result)) throw new ValidationError('Välj resultat');
  const r = await sql`UPDATE asset_count_items SET result = ${result}, location = ${str(input, 'location', { max: 150 })}, note = ${str(input, 'note', { max: 500 })}, checked_by = ${actor.userId}, checked_at = now()
    WHERE count_id = ${countId} AND asset_id = ${assetId} AND company_id = ${actor.companyId} RETURNING asset_id`;
  if (!r.length) throw new NotFoundError('Tillgången i inventeringen');
}

/** Skanning av QR-etiketten: tillgången med inventarienumret markeras som funnen i pågående inventering */
export async function scan(actor: Actor, tag: string) {
  const [c] = await sql<{ id: number }[]>`SELECT id FROM asset_counts WHERE company_id = ${actor.companyId} AND status = 'open'`;
  if (!c) throw new ConflictError('Det finns ingen pågående inventering');
  const [a] = await sql<{ id: number; name: string }[]>`SELECT id, name FROM assets WHERE company_id = ${actor.companyId} AND tag = ${tag} AND tag <> ''`;
  if (!a) throw new NotFoundError(`Tillgång med nummer ${tag}`);
  await mark(actor, c.id, a.id, { result: 'found' });
  return a.name;
}

/** Plats, ansvarig och inventarienummer på tillgången */
export async function setDetails(actor: Actor, assetId: number, input: Record<string, unknown>) {
  const tag = str(input, 'tag', { max: 40 });
  if (tag) { const [d] = await sql`SELECT 1 FROM assets WHERE company_id = ${actor.companyId} AND tag = ${tag} AND id <> ${assetId}`; if (d) throw new ConflictError(`Inventarienummer ${tag} används redan`); }
  const r = await sql`UPDATE assets SET tag = ${tag}, location = ${str(input, 'location', { max: 150 })}, responsible = ${str(input, 'responsible', { max: 150 })} WHERE id = ${assetId} AND company_id = ${actor.companyId} RETURNING id`;
  if (!r.length) throw new NotFoundError('Tillgången');
}

/** Avslutar inventeringen och skickar protokollet för signering */
export async function close(actor: Actor, countId: number, input: Record<string, unknown>) {
  await openCount(actor, countId);
  const list = await items(actor.companyId, countId);
  if (list.some((i) => !i.result)) throw new ConflictError('Alla tillgångar ska kontrolleras innan inventeringen avslutas');
  const [c] = await sql<{ date: string }[]>`SELECT to_char(date,'YYYY-MM-DD') AS date FROM asset_counts WHERE id = ${countId}`;
  const [co] = await sql<{ name: string }[]>`SELECT name FROM companies WHERE id = ${actor.companyId}`;
  const name = str(input, 'signer_name', { required: true, label: 'Undertecknare', max: 150 }), email = str(input, 'signer_email', { required: true, label: 'E-post', max: 200 });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ValidationError('Ogiltig e-postadress');
  const doc = await createDocument(actor, { title: `Inventeringsprotokoll inventarier ${c.date}`, html: protocolHtml({ company: co.name, date: c.date, items: list.map((i) => ({ tag: i.tag, name: i.name, location: i.location, result: i.result, note: i.note, book: formatAmount(i.book) })) }),
    source_module: 'inventering', source_id: countId, signers: [{ name, email }] });
  await sendDocument(actor, doc.id);
  await sql`UPDATE asset_counts SET status = 'closed', closed_at = now(), document_id = ${doc.id} WHERE id = ${countId} AND company_id = ${actor.companyId}`;
  await auditBy(sql, actor, 'close', 'asset_count', countId);
}

/** Utrangerar de tillgångar som saknades vid inventeringen (bokfört värde som förlust) */
export async function scrapMissing(actor: Actor, countId: number, input: Record<string, unknown>) {
  const [c] = await sql<{ status: string; date: string }[]>`SELECT status, to_char(date,'YYYY-MM-DD') AS date FROM asset_counts WHERE id = ${countId} AND company_id = ${actor.companyId}`;
  if (!c) throw new NotFoundError('Inventeringen');
  if (c.status !== 'closed') throw new ConflictError('Avsluta inventeringen först');
  const missing = (await items(actor.companyId, countId)).filter((i) => i.result === 'missing' && i.status === 'active');
  if (!missing.length) throw new ConflictError('Inga saknade tillgångar att utrangera');
  const d = String(input.date ?? '') || c.date;
  for (const m of missing) await disposeAsset(actor, m.asset_id, { date: d, price: '0' });
  return missing.length;
}
