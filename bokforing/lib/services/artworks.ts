import 'server-only';
import { sql } from '@/lib/db';
import { ConflictError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { ASSET_CATEGORIES, periodOf } from '@/lib/assets';
import { ACCOUNTS, TREATMENT_LABELS, classifyArt, type Treatment } from '@/lib/artworks';
import { halfPriceBase } from '@/lib/small-assets';
import { today } from '@/lib/format';
import { disposeAsset, ensureAccounts } from './assets';
import { bool, date, int, str } from './input';
import type { Actor } from './actor';

export async function overview(companyId: number) {
  const rows = await sql<{ id: number; title: string; artist: string; original: boolean; acquired_on: string; cost: number; location: string; treatment: Treatment; voucher_id: number | null; disposed_on: string | null }[]>`
    SELECT id, title, artist, original, to_char(acquired_on,'YYYY-MM-DD') AS acquired_on, cost::float8 AS cost, location, treatment, voucher_id, to_char(disposed_on,'YYYY-MM-DD') AS disposed_on
    FROM artworks WHERE company_id = ${companyId} ORDER BY acquired_on DESC, id DESC`;
  const active = rows.filter((r) => !r.disposed_on);
  const sum = (t: Treatment) => active.filter((r) => r.treatment === t).reduce((s, r) => s + r.cost, 0);
  return { rows: rows.map((r) => ({ ...r, label: TREATMENT_LABELS[r.treatment] })), lasting: sum('asset'), depreciating: sum('depreciate'), half: halfPriceBase(Number(today().slice(0, 4))) };
}

/** Registrerar konstverket, bedömer avdragsrätten och bokför inköpet */
export async function register(actor: Actor, input: Record<string, unknown>) {
  const title = str(input, 'title', { required: true, label: 'Titel', max: 200 });
  const acquired = date(input, 'acquired_on', 'Inköpt');
  const cost = parseAmount(str(input, 'cost'));
  if (cost == null || cost <= 0) throw new ValidationError('Ange anskaffningsvärdet exkl. moms');
  const lasting = bool(input, 'lasting');
  const book = bool(input, 'book');
  const bank = book ? int(input, 'bank_account', 'Betalkonto') : 0;
  if (book && !((bank >= 1900 && bank <= 1999) || bank === 2440)) throw new ValidationError('Betalkonto ska vara ett bankkonto (19xx) eller leverantörsskulder (2440)');
  const c = classifyArt({ cost, lasting, year: Number(acquired.slice(0, 4)) });
  return sql.begin(async (tx) => {
    const [a] = await tx<{ id: number }[]>`INSERT INTO artworks (company_id, title, artist, original, acquired_on, cost, location, treatment)
      VALUES (${actor.companyId}, ${title}, ${str(input, 'artist', { max: 200 })}, ${bool(input, 'original')}, ${acquired}, ${cost}, ${str(input, 'location', { max: 200 })}, ${c.treatment}) RETURNING id`;
    if (book) {
      const account = ACCOUNTS[c.treatment];
      const names: Record<number, string> = { 5410: 'Förbrukningsinventarier', 1220: 'Inventarier och verktyg', 1290: 'Övriga materiella anläggningstillgångar (konst)' };
      await tx`INSERT INTO accounts (company_id, number, name) VALUES (${actor.companyId}, ${account}, ${names[account]}) ON CONFLICT DO NOTHING`;
      const v = await createVoucher(tx, { actor, date: acquired, description: `Konst: ${title}`, lines: fromSigned([{ account, amount: cost }, { account: bank, amount: -cost }]), sourceType: 'artwork', sourceId: a.id });
      await tx`UPDATE artworks SET voucher_id = ${v.id} WHERE id = ${a.id}`;
      if (c.treatment === 'depreciate') {
        const cat = ASSET_CATEGORIES.inventarier;
        await ensureAccounts(tx, actor.companyId, 'inventarier');
        await tx`INSERT INTO assets (company_id, name, category, asset_account, acc_dep_account, dep_account, acquired_on, cost, residual, life_months, dep_start, source_voucher_id, notes, created_by)
          VALUES (${actor.companyId}, ${`Konst: ${title}`}, 'inventarier', ${cat.asset}, ${cat.accDep}, ${cat.dep}, ${acquired}, ${cost}, 0, ${cat.life}, ${`${periodOf(acquired)}-01`}, ${v.id}, 'Dekorativ konst utan bestående värde', ${actor.userId})`;
      }
    }
    await auditBy(tx, actor, 'create', 'artwork', a.id, { cost, treatment: c.treatment });
    return c;
  });
}

export async function dispose(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = date(input, 'disposed_on', 'Datum');
  const [w] = await sql<{ title: string; cost: number; treatment: string; voucher_id: number | null; disposed_on: string | null }[]>`
    SELECT title, cost, treatment, voucher_id, disposed_on FROM artworks WHERE id = ${id} AND company_id = ${actor.companyId}`;
  if (!w || w.disposed_on) throw new ConflictError('Konstverket finns inte eller är redan avyttrat');
  // Inventarie i anläggningsregistret: utrangeras där så att avskrivningen upphör och restvärdet skrivs ned
  if (w.treatment === 'depreciate' && w.voucher_id) {
    const [asset] = await sql<{ id: number }[]>`SELECT id FROM assets WHERE company_id = ${actor.companyId} AND source_voucher_id = ${w.voucher_id} AND status = 'active'`;
    if (asset) await disposeAsset(actor, asset.id, { date: d, price: '0' });
  }
  await sql.begin(async (tx) => {
    const r = await tx`UPDATE artworks SET disposed_on = ${d} WHERE id = ${id} AND company_id = ${actor.companyId} AND disposed_on IS NULL RETURNING id`;
    if (!r.length) throw new ConflictError('Konstverket finns inte eller är redan avyttrat');
    // Konst med bestående värde (1290): anskaffningsvärdet bokas bort
    if (w.treatment === 'asset' && w.voucher_id) {
      await tx`INSERT INTO accounts (company_id, number, name) VALUES (${actor.companyId}, 7973, 'Förlust vid avyttring av maskiner och inventarier') ON CONFLICT DO NOTHING`;
      await createVoucher(tx, { actor, date: d, description: `Avyttrad konst: ${w.title}`, lines: fromSigned([{ account: 7973, amount: w.cost }, { account: ACCOUNTS.asset, amount: -w.cost }]), sourceType: 'artwork', sourceId: id });
    }
    await auditBy(tx, actor, 'dispose', 'artwork', id, { date: d });
  });
}
