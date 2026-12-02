import Link from 'next/link';
import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr } from '@/lib/format';
import { EMPLOYER_FEE, TAX } from '@/lib/multiyear';
import { YEARS, overview } from '@/lib/services/multiyear';
import { removeAction, saveAction } from './actions';

export const dynamic = 'force-dynamic';
const sv = (x: number) => x.toLocaleString('sv-SE');

export default async function MultiYear({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const sp = await searchParams;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id, Number(sp.plan) || undefined);
  const id = company.id, b = `/c/${id}/rapporter/flerarsplan`;
  const yrs = Array.from({ length: YEARS }, (_, i) => i);
  const field = (name: string, i: number, v: string) => <td key={i}><input name={`${name}_${i + 1}`} defaultValue={v} inputMode="decimal" style={{ maxWidth: '7rem' }} aria-label={`${name} år ${i + 1}`} /></td>;
  const lines: [string, (r: (typeof o.rows)[number]) => string, string][] = [['Omsättning', (r) => kr(r.revenue), 'revenue'], ['Varor och material', (r) => kr(r.goods), 'goods'], ['Personalkostnader', (r) => kr(r.personnel), 'personnel'],
    ['Övriga kostnader', (r) => kr(r.other), 'other'], ['Avskrivningar', (r) => kr(r.depreciation), 'dep'], ['Rörelseresultat', (r) => kr(r.ebit), 'ebit'], ['Rörelsemarginal', (r) => (r.margin == null ? '–' : `${sv(r.margin)} %`), 'margin'],
    ['Skatt', (r) => kr(r.tax), 'tax'], ['Årets resultat', (r) => kr(r.net), 'net'], ['Investeringar', (r) => kr(r.investment), 'inv'], ['Kassaflöde', (r) => kr(r.cashFlow), 'cash']];
  return (
    <div style={{ maxWidth: 1200 }}>
      <h1>Flerårsplan</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Utgångsläget är de senaste 12 månaderna: omsättning {kr(o.base.revenue)}, bruttomarginal {sv(o.base.grossMargin)} %, {o.base.employees} anställda. Personalkostnaden räknas som månadslön × 12 med arbetsgivaravgifter {sv(EMPLOYER_FEE * 100)} %, skatten som {sv(TAX * 100)} % av ett positivt resultat. Investeringar skrivs av linjärt.</p>
      {o.plans.length > 0 && <p className="small">Scenarier: {o.plans.map((p) => <span key={p.id}><Link href={`${b}?plan=${p.id}`}>{p.name}</Link> </span>)}</p>}
      <form action={saveAction.bind(null, id)} className="card">
        <label>Namn på scenariot<input name="name" defaultValue={o.current?.name ?? 'Grundscenario'} required maxLength={100} /></label>
        <div style={{ overflowX: 'auto' }}><table className="small"><thead><tr><th></th>{yrs.map((i) => <th key={i}>År {i + 1}</th>)}</tr></thead><tbody>
          <tr><td>Tillväxt (%)</td>{yrs.map((i) => field('growth', i, sv(o.assumptions[i].growth)))}</tr>
          <tr><td>Bruttomarginal (%)</td>{yrs.map((i) => field('gross', i, sv(o.assumptions[i].grossMargin)))}</tr>
          <tr><td>Anställda</td>{yrs.map((i) => field('employees', i, sv(o.assumptions[i].employees)))}</tr>
          <tr><td>Snittlön per månad (kr)</td>{yrs.map((i) => field('salary', i, String(o.assumptions[i].monthlySalary / 100)))}</tr>
          <tr><td>Övriga kostnader (% ändring)</td>{yrs.map((i) => field('other', i, sv(o.assumptions[i].otherGrowth)))}</tr>
          <tr><td>Investeringar (kr)</td>{yrs.map((i) => field('investment', i, String(o.assumptions[i].investment / 100)))}</tr>
          <tr><td>Avskrivningstid (år)</td>{yrs.map((i) => field('depyears', i, sv(o.assumptions[i].depYears)))}</tr>
        </tbody></table></div>
        <div><button>Spara scenario</button></div>
      </form>
      <table className="small my-table"><thead><tr><th></th>{o.rows.map((r) => <th key={r.year} className="num">År {r.year}</th>)}</tr></thead>
        <tbody>{lines.map(([label, fn, key]) => <tr key={key} className="my-row" data-key={key}><td>{label}</td>{o.rows.map((r) => <td key={r.year} className="num">{fn(r)}</td>)}</tr>)}</tbody></table>
      {o.plans.length > 1 && <><h2>Jämförelse av rörelseresultat</h2><table className="small"><thead><tr><th>Scenario</th>{yrs.map((i) => <th key={i} className="num">År {i + 1}</th>)}</tr></thead>
        <tbody>{o.plans.map((p) => <tr key={p.id} className="my-compare" data-name={p.name}><td>{p.name}</td>{p.rows.map((r) => <td key={r.year} className="num">{kr(r.ebit)}</td>)}</tr>)}</tbody></table></>}
      {o.current && <form action={removeAction.bind(null, id, o.current.id)}><button className="link">Ta bort scenariot</button></form>}
    </div>
  );
}
