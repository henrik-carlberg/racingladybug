import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/grocery';
import { prevMonth } from '@/lib/grocery';
import { dayAction, settleAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Livsmedel({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const sp = await searchParams;
  const t = today();
  const month = typeof sp.month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) ? sp.month : prevMonth(t);
  const o = await overview(company.id, month);
  const id = company.id;
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Livsmedelsbutik</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Livsmedel har 12 % moms och övriga varor 25 %. Pant ligger utanför momsen: pant som kunderna betalar är en skuld till pantsystemet och pant som butiken betalar ut för returer är en fordran – de nettas vid månadsavräkningen.
        Som spelombud tar butiken emot insatser för ombudsgivarens räkning och betalar ut vinster. Provisionen för spel är momsfri, provisionen som paketombud har 25 % moms. När en månad är avräknad går det inte att lägga till pant eller spel för den.</p>
      <h2>Dagskassa</h2>
      <form action={dayAction.bind(null, id)} className="row lm-day">
        <input type="date" name="day" defaultValue={t} aria-label="Datum" />
        <input name="food" placeholder="Livsmedel 12 %" inputMode="decimal" aria-label="Livsmedel" style={{ maxWidth: '8rem' }} />
        <input name="other" placeholder="Övrigt 25 %" inputMode="decimal" aria-label="Övrigt" style={{ maxWidth: '8rem' }} />
        <input name="pant_in" placeholder="Pant in" inputMode="decimal" aria-label="Inbetald pant" style={{ maxWidth: '6rem' }} />
        <input name="pant_out" placeholder="Pant ut" inputMode="decimal" aria-label="Utbetald pant" style={{ maxWidth: '6rem' }} />
        <input name="stakes" placeholder="Spelinsatser" inputMode="decimal" aria-label="Spelinsatser" style={{ maxWidth: '7rem' }} />
        <input name="payouts" placeholder="Vinster ut" inputMode="decimal" aria-label="Vinstutbetalningar" style={{ maxWidth: '7rem' }} />
        {bank}<button>Bokför dagskassa</button>
      </form>
      <form className="row small" method="get"><input name="month" defaultValue={month} aria-label="Månad" style={{ maxWidth: '6rem' }} /><button className="secondary">Visa månad</button></form>
      <h2>Månad {month}</h2>
      <table className="small"><tbody>
        <tr><td>Livsmedel</td><td className="num lm-food">{kr(o.totals.food)}</td></tr><tr><td>Övrigt</td><td className="num">{kr(o.totals.other)}</td></tr>
        <tr><td>Pant in / ut</td><td className="num"><span className="lm-pant-in">{kr(o.totals.pantIn)}</span> / <span className="lm-pant-out">{kr(o.totals.pantOut)}</span></td></tr>
        <tr><td>Spelinsatser / vinster</td><td className="num"><span className="lm-stakes">{kr(o.totals.stakes)}</span> / {kr(o.totals.payouts)}</td></tr></tbody></table>
      <div className="row">
        {o.pant ? <span className="good lm-pant-done">Pant avräknad</span> : o.ended && (o.totals.pantIn > 0 || o.totals.pantOut > 0) &&
          <form action={settleAction.bind(null, id)} className="row lm-pant"><input type="hidden" name="kind" value="pant" /><input type="hidden" name="period" value={month} />{bank}<button className="secondary">Avräkna pant {month}</button></form>}
        {o.agent ? <span className="good lm-agent-done">Ombudsredovisning gjord</span> : o.ended && (o.totals.stakes > 0 || o.totals.payouts > 0) &&
          <form action={settleAction.bind(null, id)} className="row lm-agent"><input type="hidden" name="kind" value="agent" /><input type="hidden" name="period" value={month} />
            <input name="commission" placeholder="Spelprovision" inputMode="decimal" aria-label="Spelprovision" style={{ maxWidth: '7rem' }} />
            <input name="parcel" placeholder="Paketprovision inkl. moms" inputMode="decimal" aria-label="Paketprovision" style={{ maxWidth: '9rem' }} />{bank}<button className="secondary">Ombudsredovisning {month}</button></form>}
      </div>
    </div>
  );
}
