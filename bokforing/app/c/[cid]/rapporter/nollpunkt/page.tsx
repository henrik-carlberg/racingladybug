import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr } from '@/lib/format';
import { parseAmount } from '@/lib/money';
import { overview } from '@/lib/services/break-even';
import { markAction } from './actions';

export const dynamic = 'force-dynamic';
const pct = (v: string | string[] | undefined) => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? Math.max(-90, Math.min(500, n)) : 0; };

export default async function BreakEven({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const sp = await searchParams;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const w = { pricePct: pct(sp.pris), volumePct: pct(sp.volym), fixedChange: parseAmount(String(sp.fasta ?? '')) ?? 0 };
  const o = await overview(company.id, w);
  const id = company.id;
  const card = (label: string, b: NonNullable<typeof o.scenario>, cls: string) => (
    <div className={`card ${cls}`} style={{ flex: '1 1 320px' }}><h2 style={{ marginTop: 0 }}>{label}</h2><table className="small"><tbody>
      <tr><td>Omsättning</td><td className="num">{kr(b.sales)}</td></tr><tr><td>Rörliga kostnader</td><td className="num">{kr(b.variable)}</td></tr>
      <tr><td>Täckningsbidrag</td><td className="num">{kr(b.contribution)} ({b.ratio.toLocaleString('sv-SE')} %)</td></tr><tr><td>Fasta kostnader</td><td className="num">{kr(b.fixed)}</td></tr>
      <tr><td>Resultat</td><td className="num">{kr(b.result)}</td></tr>
      <tr><td><b>Nollpunktsomsättning per år</b></td><td className="num be-point"><b>{b.breakEven == null ? '–' : kr(b.breakEven)}</b></td></tr>
      <tr><td>per månad</td><td className="num">{b.breakEvenMonth == null ? '–' : kr(b.breakEvenMonth)}</td></tr>
      <tr><td>Säkerhetsmarginal</td><td className="num be-safety">{b.safety == null ? '–' : `${kr(b.safety)} (${b.safetyPct?.toLocaleString('sv-SE')} %)`}</td></tr>
    </tbody></table></div>);
  return (
    <div style={{ maxWidth: 1100 }}>
      <h1>Nollpunktsanalys</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Senaste 12 månaderna ur bokföringen. Varor och material (40–49) räknas som rörliga kostnader och övriga rörelsekostnader som fasta – ändra per konto nedan. Nollpunkten är den omsättning där täckningsbidraget precis täcker de fasta kostnaderna.</p>
      <form method="get" className="row card">
        <label>Pris (%)<input name="pris" defaultValue={w.pricePct || ''} inputMode="decimal" /></label>
        <label>Volym (%)<input name="volym" defaultValue={w.volumePct || ''} inputMode="decimal" /></label>
        <label>Fasta kostnader, ändring per år (kr)<input name="fasta" defaultValue={w.fixedChange ? String(w.fixedChange / 100) : ''} inputMode="decimal" /></label>
        <div><button>Räkna</button></div>
      </form>
      <div className="row">{card('Utfall', o.base, 'be-base')}{o.scenario && card('Tänk om', o.scenario, 'be-scenario')}</div>
      <h2>Kostnadskonton</h2>
      <table className="small"><thead><tr><th>Konto</th><th className="num">Belopp</th><th>Typ</th><th></th></tr></thead>
        <tbody>{o.costs.map((c) => <tr key={c.account} className="be-account" data-account={c.account} data-kind={c.kind}><td>{c.account} {c.name ?? ''}</td><td className="num">{kr(c.amount)}</td><td>{c.kind === 'variable' ? 'Rörlig' : 'Fast'}{c.marked ? ' (ändrad)' : ''}</td>
          <td><form action={markAction.bind(null, id)} className="row" style={{ gap: '.3rem' }}><input type="hidden" name="account" value={c.account} />
            <select name="kind" defaultValue={c.marked ? c.kind : 'default'} aria-label="Typ"><option value="default">Standard</option><option value="variable">Rörlig</option><option value="fixed">Fast</option></select><button className="secondary">Spara</button></form></td></tr>)}</tbody></table>
    </div>
  );
}
