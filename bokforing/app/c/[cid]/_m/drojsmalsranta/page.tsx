import Link from 'next/link';
import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr } from '@/lib/format';
import { overview } from '@/lib/services/late-interest';
import { invoiceAction, settingsAction, waiveAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function LateInterest({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'invoicing' });
  const o = await overview(company.id);
  const id = company.id, s = o.settings;
  return (
    <div style={{ maxWidth: 1100 }}>
      <h1>Dröjsmålsränta</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Ränta på kundfakturor som betalats efter förfallodagen eller fortfarande är obetalda, enligt räntelagen: Riksbankens referensränta ({s.reference_rate.toLocaleString('sv-SE')} %) plus {s.margin.toLocaleString('sv-SE')} procentenheter = <strong className="li-rate">{o.rate.toLocaleString('sv-SE')} %</strong> per år från förfallodagen.
        Räntan samlas på en räntefaktura per kund (utan moms, ränteintäkt på 8313) eller efterskänks. Referensräntan ändras den 1 januari och 1 juli – uppdatera den nedan.</p>
      {o.customers.map((c) => <section key={c.id} className="card stack li-customer" data-name={c.name} style={{ marginBottom: '.75rem' }}>
        <div className="row" style={{ justifyContent: 'space-between' }}><strong>{c.name}</strong><span>Ränta: <strong className="li-total">{kr(c.total)}</strong> kr</span></div>
        <table className="small"><thead><tr><th>Faktura</th><th>Förföll</th><th>Betald</th><th className="num">Belopp</th><th className="num">Dagar</th><th className="num">Ränta</th><th></th></tr></thead>
          <tbody>{c.rows.map((r) => <tr key={r.id} className="li-row" data-number={r.number}><td>{r.number}</td><td>{r.due_date}</td><td>{r.paid_date ?? 'obetald'}</td><td className="num">{kr(r.base)}</td><td className="num">{r.days}</td><td className="num li-amount">{kr(r.amount)}</td>
            <td><form action={waiveAction.bind(null, id, r.id)}><button className="link">Efterskänk</button></form></td></tr>)}</tbody></table>
        {c.blocked ? <p className="small muted" style={{ margin: 0 }}>Privatperson – ränta faktureras inte till konsumenter enligt inställningen.</p>
          : c.belowMin ? <p className="small muted" style={{ margin: 0 }}>Under gränsen på {kr(s.min_amount)} kr för räntefakturor.</p>
            : <form action={invoiceAction.bind(null, id, c.id)}><button>Skapa räntefaktura</button></form>}
      </section>)}
      {!o.customers.length && <p className="muted">Ingen ränta att debitera.</p>}

      <h2>Inställningar</h2>
      <form action={settingsAction.bind(null, id)} className="row card">
        <label>Referensränta %<input name="reference_rate" inputMode="decimal" defaultValue={String(s.reference_rate)} /></label>
        <label>Tillägg (procentenheter)<input name="margin" inputMode="decimal" defaultValue={String(s.margin)} /></label>
        <label>Minsta belopp för räntefaktura (kr)<input name="min_amount" inputMode="decimal" defaultValue={String(s.min_amount / 100)} /></label>
        <label className="small"><input type="checkbox" name="include_consumers" defaultChecked={s.include_consumers} /> Fakturera ränta även till privatpersoner</label>
        <div><button>Spara</button></div>
      </form>

      {o.history.length > 0 && <><h2>Debiterat och efterskänkt</h2>
        <table className="small li-history"><tbody>{o.history.map((h) => <tr key={h.id} data-waived={h.waived ? '1' : '0'}><td>{h.customer}</td><td>Faktura {h.number}</td><td>{h.from} – {h.to}</td><td className="num">{kr(h.amount)}</td>
          <td>{h.waived ? 'Efterskänkt' : h.interest_invoice_id ? <Link href={`/c/${id}/fakturor/${h.interest_invoice_id}`}>Räntefaktura</Link> : 'Räntefakturan är borttagen'}</td></tr>)}</tbody></table></>}
    </div>
  );
}
