import Link from 'next/link';
import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/tax-forecast';
import { liquidityAction, payAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function TaxForecast({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const sp = await searchParams;
  const pfond = Math.max(0, Math.min(25, Number(String(sp.pfond ?? '0').replace(',', '.')) || 0));
  const o = await overview(company.id, pfond);
  const id = company.id;
  if (!o) return <div><h1>Skatteprognos</h1><p>Det finns inget räkenskapsår som omfattar dagens datum.</p></div>;
  if (o.companyType !== 'AB') return <div><h1>Skatteprognos</h1><p>Prognosen gäller aktiebolag. För enskild firma och handelsbolag – se <Link href={`/c/${id}/skatt`}>Skatt</Link>.</p></div>;
  return (
    <div style={{ maxWidth: 1000 }}>
      <h1>Skatteprognos och fyllnadsinbetalning</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Årets bolagsskatt räknat på resultatet hittills plus {o.method === 'budget' ? 'budgeten' : 'utfallet uppräknat'} för resten av räkenskapsåret {o.fy.start_date} – {o.fy.end_date}, med ej avdragsgilla kostnader och en eventuell periodiseringsfond.
        Jämförs med den debiterade preliminärskatten. Betalar du in mellanskillnaden i tid slipper du kostnadsränta: belopp över 30 000 kr senast den 12:e i andra månaden efter årets slut och resten senast den 3:e i femte månaden.</p>
      <form className="row card"><label>Periodiseringsfond (% av överskottet, högst 25)<input name="pfond" defaultValue={String(pfond)} inputMode="decimal" style={{ width: '5rem' }} /></label><div><button className="secondary">Räkna om</button></div></form>
      <table className="tf-calc"><tbody>
        <tr><td>Resultat hittills ({o.monthsElapsed} av {o.monthsTotal} månader)</td><td className="num">{kr(o.ytd)}</td></tr>
        <tr><td>Resten av året ({o.method === 'budget' ? 'budget' : 'uppräknat'})</td><td className="num tf-rest">{kr(o.rest)}</td></tr>
        <tr><td>Ej avdragsgilla kostnader hittills</td><td className="num">{kr(o.nonDeductible)}</td></tr>
        {o.fund > 0 && <tr><td>Avsättning till periodiseringsfond</td><td className="num">−{kr(o.fund)}</td></tr>}
        <tr><td>Skattepliktigt överskott</td><td className="num">{kr(o.taxable)}</td></tr>
        <tr className="sum"><td>Beräknad bolagsskatt (20,6 %)</td><td className="num tf-tax">{kr(o.tax)}</td></tr>
        <tr><td>Debiterad preliminärskatt ({kr(o.monthly)} kr × {o.monthsTotal})</td><td className="num tf-paid">{kr(o.paid)}</td></tr>
        <tr className="sum"><td>{o.plan.diff > 0 ? 'Att betala in' : 'Inbetalt för mycket'}</td><td className="num tf-diff">{kr(Math.abs(o.plan.diff))}</td></tr>
      </tbody></table>
      {!o.monthly && <p className="small warn">Ange debiterad preliminärskatt per månad under <Link href={`/c/${id}/skatt`}>Skatt</Link>.</p>}
      {o.plan.payments.length > 0 ? <section className="card tf-plan">
        <h2 style={{ marginTop: 0 }}>Fyllnadsinbetalning</h2>
        <ul>{o.plan.payments.map((p) => <li key={p.date} className="tf-payment" data-date={p.date}>Senast {p.date}: <strong>{kr(p.amount)}</strong> kr</li>)}</ul>
        <p className="small">Det sparar uppskattningsvis <strong className="tf-avoided">{kr(o.plan.avoided)}</strong> kr i kostnadsränta ({o.lowRatePct.toLocaleString('sv-SE')} %) fram till att kvarskatten förfaller. Kostnadsräntan är inte avdragsgill.
          {o.topped > 0 && ` Fyllnadsinbetalningar bokförda hittills: ${kr(o.topped)} kr.`}</p>
        <div className="row">
          {o.liq && <form action={liquidityAction.bind(null, id)}><input type="hidden" name="pfond" value={pfond} /><button className="secondary">Lägg in i likviditetsprognosen</button></form>}
          <form action={payAction.bind(null, id)} className="row"><label>Datum<input type="date" name="date" defaultValue={today()} /></label><label>Belopp (kr)<input name="amount" inputMode="decimal" defaultValue={String(o.plan.payments[0].amount / 100)} /></label><div><button>Bokför inbetalning till skattekontot</button></div></form>
        </div>
      </section> : <p className="tf-ok">Den debiterade preliminärskatten räcker – ingen fyllnadsinbetalning behövs.</p>}
      <p className="small"><Link href={`/c/${id}/skatt`}>Ändra preliminärskatten</Link> · <Link href={`/c/${id}/skattekonto`}>Skattekontot</Link></p>
    </div>
  );
}
