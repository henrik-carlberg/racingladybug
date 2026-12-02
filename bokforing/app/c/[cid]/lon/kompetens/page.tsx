import Link from 'next/link';
import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { LEVEL } from '@/lib/competence';
import { overview } from '@/lib/services/competence';
import { competencyAction, employeeRoleAction, levelAction, requirementAction, roleAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Competence({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'payroll' });
  const o = await overview(company.id);
  const id = company.id;
  const lv = (e: number, c: number) => o.levels[`${e}:${c}`] ?? 0;
  const req = (r: number, c: number) => o.requirements.find((x) => x.role === r && x.competency === c)?.min ?? 0;
  return (
    <div style={{ maxWidth: 1150 }}>
      <h1>Kompetensmatris</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Vilka kompetenser varje roll kräver och vilken nivå de anställda har (1 grund, 2 självständig, 3 expert). En utbildning eller ett certifikat med kompetensens titel under <Link href={`/c/${id}/lon/utbildning`}>Utbildning och behörigheter</Link> räknas som nivå 2 så länge det gäller.
        Luckor och kompetenser som bara en person har syns här och i kontinuitetsplanen.</p>
      <div className="row">
        <div className={`card stat ${o.gaps.length ? 'warn' : ''}`}><div className="label">Luckor</div><div className="value km-gaps">{o.gaps.length}</div></div>
        <div className={`card stat ${o.singles.length ? 'warn' : ''}`}><div className="label">Ensamberoenden</div><div className="value km-singles">{o.singles.length}</div></div>
        <div className="card stat"><div className="label">Går ut inom 90 dagar</div><div className="value">{o.expiring.length}</div></div>
      </div>
      {o.competencies.length > 0 && <table className="small km-matrix"><thead><tr><th></th>{o.competencies.map((c) => <th key={c.id} className="num">{c.name}</th>)}</tr></thead>
        <tbody>{o.employees.map((e) => <tr key={e.id} data-name={e.name}><td>{e.name}<div className="muted">{e.roles.map((r) => o.roles.find((x) => x.id === r)?.name).join(', ')}</div></td>
          {o.competencies.map((c) => <td key={c.id} className="num" data-competency={c.name} data-level={lv(e.id, c.id)}>{lv(e.id, c.id) ? LEVEL[lv(e.id, c.id)] : '–'}</td>)}</tr>)}
          {o.roles.map((r) => <tr key={`r${r.id}`} className="muted"><td>Krav: {r.name}</td>{o.competencies.map((c) => <td key={c.id} className="num">{req(r.id, c.id) ? `≥ ${req(r.id, c.id)}` : ''}</td>)}</tr>)}</tbody></table>}

      {o.gaps.length > 0 && <><h2>Luckor</h2><ul className="km-gap-list">{o.gaps.map((g) => <li key={`${g.employee}:${g.competency}`} data-employee={g.employeeName} data-competency={g.name}>{g.employeeName}: {g.name} – har {g.has ? LEVEL[g.has].toLowerCase() : 'ingen'}, rollen kräver {LEVEL[g.need].toLowerCase()}{g.training && ` · utbildning: ${g.training}`}</li>)}</ul></>}
      {o.singles.length > 0 && <><h2>Ensamberoenden</h2><ul className="km-single-list">{o.singles.map((s) => <li key={s.competency} data-competency={s.name}>{s.name}: {s.holderNames.length ? `bara ${s.holderNames[0]}` : 'ingen'} kan självständigt</li>)}</ul></>}
      {o.expiring.length > 0 && <><h2>Går ut snart</h2><ul className="small">{o.expiring.map((x, i) => <li key={i}>{x.employeeName}: {x.name} gäller till {x.validUntil}</li>)}</ul></>}

      <h2>Registrera</h2>
      <form action={levelAction.bind(null, id)} className="row card"><label>Anställd<select name="employee_id">{o.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
        <label>Kompetens<select name="competency_id">{o.competencies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label>Nivå<select name="level"><option value="1">1 Grund</option><option value="2">2 Självständig</option><option value="3">3 Expert</option><option value="0">Ta bort</option></select></label>
        <label>Gäller till<input type="date" name="valid_until" /></label><div><button>Spara nivå</button></div></form>
      <div className="row">
        <form action={competencyAction.bind(null, id)} className="row card" style={{ flex: '1 1 380px' }}><label>Ny kompetens<input name="name" required maxLength={150} /></label><label>Utbildning/certifikat som ger den<input name="training_title" maxLength={200} /></label><div><button>Lägg till</button></div></form>
        <form action={roleAction.bind(null, id)} className="row card" style={{ flex: '1 1 260px' }}><label>Ny roll<input name="name" required maxLength={150} /></label><div><button>Lägg till</button></div></form>
      </div>
      <div className="row">
        <form action={requirementAction.bind(null, id)} className="row card" style={{ flex: '1 1 380px' }}><label>Roll<select name="role_id">{o.roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
          <label>Kompetens<select name="competency_id">{o.competencies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label>Krav<select name="min_level"><option value="1">≥ 1</option><option value="2">≥ 2</option><option value="3">≥ 3</option><option value="0">Inget krav</option></select></label><div><button>Spara krav</button></div></form>
        <form action={employeeRoleAction.bind(null, id)} className="row card" style={{ flex: '1 1 300px' }}><label>Anställd<select name="employee_id">{o.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
          <label>Roll<select name="role_id">{o.roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label><div><button>Koppla roll</button></div></form>
      </div>
    </div>
  );
}
