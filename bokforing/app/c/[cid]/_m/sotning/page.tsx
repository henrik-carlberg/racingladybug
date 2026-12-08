import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/chimney';
import { INTERVALS, JOBS } from '@/lib/chimney';
import { jobAction, propertyAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Sotning({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Sotning och brandskydd</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Sotning och brandskyddskontroll debiteras enligt kommunens taxa med 25 % moms. Varje objekt har en frist för brandskyddskontroll på 2, 4 eller 8 år, och försenade kontroller markeras.
        Reparation av skorsten hos en privatperson ger ROT-avdrag på 30 % av arbetet inom köparens gemensamma ROT- och RUT-tak.</p>
      <h2>Nytt objekt</h2>
      <form action={propertyAction.bind(null, id)} className="row ch-new">
        <input name="owner" placeholder="Ägare" maxLength={200} required aria-label="Ägare" /><input name="address" placeholder="Adress" maxLength={200} required aria-label="Adress" />
        <select name="kind" aria-label="Ägartyp"><option value="private">Privatperson</option><option value="company">Företag</option></select>
        <input name="pnr" placeholder="Personnummer (ÅÅÅÅMMDDNNNN)" maxLength={20} aria-label="Personnummer" />
        <select name="interval_years" aria-label="Frist">{INTERVALS.map((y) => <option key={y} value={y}>{y} år</option>)}</select>
        <input type="date" name="last_inspection" aria-label="Senaste kontroll" /><button>Lägg till</button>
      </form>
      {o.properties.length > 0 && <table><thead><tr><th>Adress</th><th>Ägare</th><th>Frist</th><th>Nästa kontroll</th><th></th></tr></thead>
        <tbody>{o.properties.map((p) => <tr key={p.id} className="ch-row" data-address={p.address}>
          <td>{p.address}</td><td>{p.owner}{p.pnr && <span className="muted small ch-pnr"> {p.pnr}</span>}</td><td>{p.interval_years} år</td>
          <td>{p.due ?? '–'}{p.overdue && <span className="bad ch-overdue"> Försenad</span>}</td>
          <td><form action={jobAction.bind(null, id, p.id)} className="row ch-job">
            <select name="kind" aria-label="Arbete">{Object.entries(JOBS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            <input name="fee" placeholder="Taxa exkl. moms" inputMode="decimal" aria-label="Taxa" style={{ maxWidth: '7rem' }} />
            <input name="labour" placeholder="Arbete exkl. moms" inputMode="decimal" aria-label="Arbete" style={{ maxWidth: '7rem' }} /><input name="material" placeholder="Material" inputMode="decimal" aria-label="Material" style={{ maxWidth: '6rem' }} />
            <input type="date" name="day" defaultValue={t} aria-label="Datum" /><button className="secondary">Fakturera</button></form></td>
        </tr>)}</tbody></table>}
      {o.jobs.length > 0 && <><h2>Senaste arbeten</h2><table><thead><tr><th>Datum</th><th>Adress</th><th>Arbete</th><th className="num">Exkl. moms</th><th className="num">ROT</th></tr></thead>
        <tbody>{o.jobs.map((j) => <tr key={j.id}><td>{j.day}</td><td>{j.address}</td><td>{JOBS[j.kind]}</td><td className="num">{kr(j.net)}</td><td className="num">{kr(j.rot)}</td></tr>)}</tbody></table></>}
      {!o.properties.length && <p className="muted">Inga objekt.</p>}
    </div>
  );
}
