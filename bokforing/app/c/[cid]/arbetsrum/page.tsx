import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/home-office';
import { bookAction, costAction, removeAction, saveAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function HomeOffice({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const sp = await searchParams;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const y0 = Number(sp.year), cur = Number(today().slice(0, 4));
  const year = Number.isInteger(y0) && y0 >= 2000 && y0 <= 2100 ? y0 : cur;
  const o = await overview(company.id, year);
  const id = company.id;
  const f = o.office;
  const locked = !!f?.voucher_id;
  return (
    <div style={{ maxWidth: 1000 }}>
      <h1>Arbetsrum i bostaden {year}</h1>
      <Flash searchParams={searchParams} />
      <p className="small"><a href={`?year=${year - 1}`}>← {year - 1}</a> · <a href={`?year=${year + 1}`}>{year + 1} →</a></p>
      <p className="small">För enskild näringsidkare. Har du ett särskilt inrättat arbetsrum som inte används privat får du dra av en skälig del av bostadskostnaden.
        Annars ger minst {o.minHours} timmars arbete i bostaden under året ett schablonavdrag: {kr(o.schablon.owned)} kr i egen bostad (ägd av dig, make eller maka), {kr(o.schablon.rented)} kr i bostadsrätt eller hyresrätt.
        Schablonavdraget görs direkt i NE-bilagan och bokförs inte.</p>
      {!o.isEF && <p className="card warn">Avdraget gäller enskild firma. I aktiebolag hyr bolaget i stället ut arbetsrummet eller betalar en ersättning.</p>}
      {o.result && <div className="row">
        <div className={`card stat ${o.result.amount ? 'good' : ''}`}><div className="label">Avdrag</div><div className="value ho-amount">{kr(o.result.amount)}</div></div>
        <div className="card"><div className="label">Metod</div><div className="ho-reason">{o.result.reason}</div>{locked && <div className="small">Bokfört · <a href={`/c/${id}/verifikationer/${f!.voucher_id}`}>verifikation</a></div>}</div>
      </div>}
      <h2>Uppgifter</h2>
      <form action={saveAction.bind(null, id, year)} className="card">
        <div className="row">
          <label>Bostad<select name="housing" defaultValue={f?.housing ?? 'rented'} disabled={locked}><option value="owned">Egen bostad (villa, ägd av dig/make/maka)</option><option value="rented">Bostadsrätt eller hyresrätt</option></select></label>
          <label>Timmar i bostaden<input name="hours" inputMode="numeric" defaultValue={f?.hours ?? 0} disabled={locked} style={{ maxWidth: '6rem' }} /></label>
          <label className="row small"><input type="checkbox" name="dedicated" defaultChecked={f?.dedicated} disabled={locked} /> Särskilt inrättat arbetsrum</label>
        </div>
        <div className="row">
          <label>Arbetsrummets yta (m²)<input name="room_area" inputMode="decimal" defaultValue={f?.room_area ?? ''} disabled={locked} style={{ maxWidth: '6rem' }} /></label>
          <label>Bostadens yta (m²)<input name="total_area" inputMode="decimal" defaultValue={f?.total_area ?? ''} disabled={locked} style={{ maxWidth: '6rem' }} /></label>
          <label>Anteckning<input name="note" maxLength={1000} defaultValue={f?.note ?? ''} disabled={locked} /></label>
        </div>
        {!locked && <button>Spara</button>}
      </form>
      {f?.dedicated && <>
        <h2>Bostadskostnader</h2>
        <p className="small">Hyra/avgift, el, värme och försäkring för hela bostaden under året. Avdraget blir arbetsrummets andel av ytan.</p>
        <table className="small"><thead><tr><th>Kostnad</th><th className="num">Belopp</th><th></th></tr></thead>
          <tbody>{o.costs.map((c) => <tr key={c.id} className="ho-cost"><td>{c.description}</td><td className="num">{kr(c.amount)}</td>
            <td>{!locked && <form action={removeAction.bind(null, id, year, c.id)}><button className="secondary">Ta bort</button></form>}</td></tr>)}
            <tr><th>Summa</th><th className="num ho-total">{kr(o.totalCosts)}</th><th></th></tr></tbody></table>
        {!locked && <form action={costAction.bind(null, id, year)} className="row card">
          <label>Kostnad<input name="description" maxLength={200} required placeholder="T.ex. Hyra" /></label>
          <label>Belopp för året (kr)<input name="amount" inputMode="decimal" required /></label>
          <div><button>Lägg till</button></div></form>}
        {!locked && o.isEF && o.result?.method === 'dedicated' && o.result.amount > 0 && <form action={bookAction.bind(null, id, year)} className="row card">
          <label>Datum<input type="date" name="date" defaultValue={`${year}-12-31`} required /></label>
          <div><button>Bokför {kr(o.result.amount)} kr som lokalkostnad (5010 mot 2018)</button></div></form>}
      </>}
    </div>
  );
}
