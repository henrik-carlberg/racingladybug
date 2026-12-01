import QRCode from 'qrcode';
import { headers } from 'next/headers';
import { requireCompany } from '@/lib/server/auth';
import { sql } from '@/lib/db';

export const dynamic = 'force-dynamic';

/** Utskrivbara etiketter: QR-koden leder till skanningssidan för tillgången */
export default async function Labels({ params }: { params: Promise<{ cid: string }> }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const h = await headers();
  const origin = `${h.get('x-forwarded-proto') ?? 'https'}://${h.get('host')}`;
  const assets = await sql<{ id: number; tag: string; name: string; location: string }[]>`SELECT id, tag, name, location FROM assets WHERE company_id = ${company.id} AND status = 'active' AND tag <> '' ORDER BY tag`;
  const labels = await Promise.all(assets.map(async (a) => ({ ...a, svg: await QRCode.toString(`${origin}/c/${company.id}/anlaggningar/inventering/skanna?tag=${encodeURIComponent(a.tag)}`, { type: 'svg', margin: 1, width: 120 }) })));
  return (
    <div>
      <h1 className="no-print">QR-etiketter</h1>
      <p className="small no-print">Skriv ut och sätt etiketterna på tillgångarna. Bara tillgångar med inventarienummer får en etikett.</p>
      <div className="ac-labels" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '.5rem' }}>
        {labels.map((l) => <div key={l.id} className="card ac-label" data-tag={l.tag} style={{ textAlign: 'center', padding: '.5rem' }}>
          <div dangerouslySetInnerHTML={{ __html: l.svg }} /><strong>{l.tag}</strong><div className="small">{l.name}</div><div className="small muted">{company.name}</div></div>)}
        {!labels.length && <p className="muted">Inga tillgångar har inventarienummer ännu.</p>}
      </div>
    </div>
  );
}
