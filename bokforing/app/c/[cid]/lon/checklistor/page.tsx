import Link from 'next/link';
import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { overview } from '@/lib/services/employee-checklists';
import { markAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Checklists({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'payroll' });
  const o = await overview(company.id);
  const id = company.id, b = `/c/${id}`;
  const href = (link: string | undefined, eid: number) => link === 'anstallda' ? `${b}/lon/anstallda/${eid}` : link === 'it-utrustning' ? `${b}/it-utrustning` : link === 'nycklar' ? `${b}/nycklar` : link ? `${b}/lon/anstallda/${eid}/${link}` : null;
  return (
    <div style={{ maxWidth: 1000 }}>
      <h1>Checklistor när någon börjar eller slutar</h1>
      <Flash searchParams={searchParams} />
      <p className="small">En checklista skapas för den som börjat de senaste tre månaderna (eller börjar senare) och för den som har ett slutdatum. Punkter markerade <i>automatiskt</i> kontrolleras mot registren – skattetabell, bankkonto, IT-utrustning och inloggning. Öppna punkter efter start- eller slutdatum syns på att göra-listan.{o.hrOn ? ' När HR-modulen har en process för den anställda används den checklistan i stället.' : ''}</p>
      <div className="row"><div className={`card stat ${o.open.length ? 'warn' : ''}`}><div className="label">Checklistor med öppna punkter</div><div className="value cl-open">{o.open.length}</div></div></div>
      {o.lists.length === 0 && <p className="muted">Ingen har börjat eller slutat nyligen.</p>}
      {o.lists.map((l) => <section key={`${l.source}${l.id}`} className="card cl-list" data-employee={l.employee} data-kind={l.kind} data-source={l.source}>
        <h2>{l.kind === 'start' ? 'Börjar' : 'Slutar'}: {l.employee} {l.date ? `(${l.date})` : ''}</h2>
        {l.href && <p className="small">Checklistan kommer från HR-processen – bocka av uppgifterna där: <Link href={l.href}>öppna HR-processen</Link>. Kontrollerna mot registren visas här.</p>}
        <ul className="small">{l.items.map((it) => <li key={it.key} className="cl-item" data-key={it.key} data-done={it.done ? '1' : '0'}>
          {it.done ? '✓' : '○'} {it.title}{it.auto && <span className="muted"> · automatiskt</span>}
          {href(it.link, l.employeeId) && <> · <Link href={href(it.link, l.employeeId)!}>öppna</Link></>}
          {!it.auto && l.source === 'own' && <form action={markAction.bind(null, id, l.id, it.key)} style={{ display: 'inline', marginLeft: '.5rem' }}><input type="hidden" name="done" value={it.done ? '0' : '1'} /><button className="link">{it.done ? 'Ångra' : 'Klar'}</button></form>}
        </li>)}</ul>
      </section>)}
    </div>
  );
}
