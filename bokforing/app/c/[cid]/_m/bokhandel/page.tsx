import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/bookstore';
import { dayAction, invoiceAction, returnAction, reviewAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Bokhandel({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Bokhandel och förlag</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Böcker – även e-böcker och ljudböcker – har 6 % moms. Övriga varor i butiken har 25 %. Förlaget säljer till bokhandlar med returrätt: en reserv för förväntade returer dras från intäkten direkt när fakturan bokförs.
        Returer krediteras med moms och tas i första hand från reserven. När returfristen (180 dagar) har gått ut löses den reserv som inte behövts upp vid kvartalsavstämningen.</p>
      <div className="row small"><span>Reserv för returer <b className="bk-reserve">{kr(o.reserve)}</b> kr</span>
        {o.dueDone ? <span className="good">Kvartal {o.due} är avstämt</span> : <form action={reviewAction.bind(null, id)} className="row"><input type="hidden" name="quarter" value={o.due} /><button className="secondary">Stäm av {o.due}</button></form>}</div>
      <h2>Dagskassa</h2>
      <form action={dayAction.bind(null, id)} className="row bk-day">
        <input type="date" name="day" defaultValue={t} aria-label="Datum" />
        <input name="books" placeholder="Böcker inkl. moms (kr)" inputMode="decimal" aria-label="Böcker" />
        <input name="other" placeholder="Övrigt inkl. moms (kr)" inputMode="decimal" aria-label="Övrigt" />
        {bank}<button>Bokför dagskassa</button>
      </form>
      <table className="small"><thead><tr><th>Dag</th><th className="num">Böcker</th><th className="num">Övrigt</th></tr></thead>
        <tbody>{o.days.map((d) => <tr key={d.day}><td>{d.day}</td><td className="num">{kr(d.books)}</td><td className="num">{kr(d.other)}</td></tr>)}
          {!o.days.length && <tr><td colSpan={3} className="muted">Inga dagar.</td></tr>}</tbody></table>
      <h2>Förlagsfakturor med returrätt</h2>
      <table className="small"><thead><tr><th>Bokhandel</th><th>Datum</th><th className="num">Netto</th><th className="num">Reserv kvar</th><th className="num">Returnerat</th><th></th></tr></thead>
        <tbody>{o.invoices.map((i) => <tr key={i.id} className="bk-invoice" data-store={i.store}><td>{i.store}</td><td>{i.invoiced_on}</td><td className="num">{kr(i.net)}</td><td className="num bk-left">{kr(i.left)}</td><td className="num bk-returned">{kr(i.returned)}</td>
          <td>{i.closed_on ? <span className="muted">Stängd {i.closed_on}</span> : i.expired ? <span className="muted">Returfristen ute</span> :
            <form action={returnAction.bind(null, id, i.id)} className="row"><input name="net" placeholder="Retur exkl. moms" inputMode="decimal" required aria-label="Retur" style={{ maxWidth: '8rem' }} /><input type="date" name="date" defaultValue={t} aria-label="Datum" /><button className="secondary">Registrera retur</button></form>}</td></tr>)}
          {!o.invoices.length && <tr><td colSpan={6} className="muted">Inga fakturor.</td></tr>}</tbody></table>
      <form action={invoiceAction.bind(null, id)} className="row bk-new">
        <input name="store" placeholder="Bokhandel" maxLength={200} required aria-label="Bokhandel" />
        <input type="date" name="invoiced_on" defaultValue={t} aria-label="Fakturadatum" />
        <input name="net" placeholder="Belopp exkl. moms (kr)" inputMode="decimal" required aria-label="Belopp" />
        <input name="return_pct" placeholder="Returreserv %" defaultValue="20" inputMode="numeric" aria-label="Returreserv i procent" style={{ maxWidth: '6rem' }} />
        <button className="secondary">Bokför faktura</button>
      </form>
      {o.reviews.length > 0 && <p className="small muted">Avstämda kvartal: {o.reviews.map((r) => `${r.quarter} (${kr(r.released)} kr)`).join(', ')}</p>}
    </div>
  );
}
