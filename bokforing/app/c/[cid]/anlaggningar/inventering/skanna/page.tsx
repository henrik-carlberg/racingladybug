import Link from 'next/link';
import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { sql } from '@/lib/db';
import { scanAction } from '../actions';

export const dynamic = 'force-dynamic';

export default async function Scan({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const tag = String((await searchParams).tag ?? '').slice(0, 40);
  const [a] = tag ? await sql<{ name: string; location: string; responsible: string; status: string }[]>`SELECT name, location, responsible, status FROM assets WHERE company_id = ${company.id} AND tag = ${tag} AND tag <> ''` : [];
  return (
    <div style={{ maxWidth: 480 }}>
      <h1>Inventering</h1>
      <Flash searchParams={searchParams} />
      {a ? <section className="card stack ac-scan"><strong>{tag}: {a.name}</strong><span className="small">{a.location}{a.responsible && ` · ${a.responsible}`}</span>
        <form action={scanAction.bind(null, company.id, tag)}><button>Markera som funnen</button></form></section>
        : <p>Ingen tillgång med nummer {tag || '–'}.</p>}
      <p className="small"><Link href={`/c/${company.id}/anlaggningar/inventering`}>Till inventeringen</Link></p>
    </div>
  );
}
