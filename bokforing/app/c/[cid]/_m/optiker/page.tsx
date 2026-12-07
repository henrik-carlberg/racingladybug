import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/optician';
import { deliverAction, saleAction, subAction, subsidyAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Optiker({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Optiker</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Synundersökning av legitimerad optiker är hälso- och sjukvård och därmed momsfri. Glasögon och kontaktlinser har 25 % moms. Regionens glasögonbidrag för barn och unga betalas direkt till optikern:
        kunden betalar resten, och bidraget bokförs som en fordran på regionen. Momsen räknas på hela priset. Linsabonnemang betalas i förskott och intäktsförs per leverans.</p>
      <div className="row small"><span>Fordran på regionen <b className="op-region">{kr(o.regionOpen)}</b> kr</span><span>Förskott linsabonnemang <b className="op-lens-deferred">{kr(o.lensDeferred)}</b> kr</span></div>
      <h2>Försäljning</h2>
      <form action={saleAction.bind(null, id)} className="row op-sale">
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" />
        <select name="kind" aria-label="Typ"><option value="glasses">Glasögon (25 % moms)</option><option value="exam">Synundersökning (momsfri)</option></select>
        <input type="date" name="sold_on" defaultValue={t} aria-label="Datum" />
        <input name="gross" placeholder="Pris inkl. moms (kr)" inputMode="decimal" required aria-label="Pris" />
        <input name="subsidy" placeholder="Glasögonbidrag (kr)" inputMode="decimal" aria-label="Glasögonbidrag" style={{ maxWidth: '9rem' }} />
        {bank}<button>Bokför försäljning</button>
      </form>
      <table className="small"><thead><tr><th>Datum</th><th>Kund</th><th>Typ</th><th className="num">Pris</th><th>Bidrag från regionen</th></tr></thead>
        <tbody>{o.sales.map((s) => <tr key={s.id} className="op-row" data-customer={s.customer} data-late={s.subsidyLate ? '1' : '0'}>
          <td>{s.sold_on}</td><td>{s.customer}</td><td>{s.kind === 'exam' ? 'Synundersökning' : 'Glasögon'}</td><td className="num">{kr(s.gross)}</td>
          <td>{s.subsidy ? <>{kr(s.subsidy)} kr {s.subsidyOpen ? <span className="row">{s.subsidyLate ? <span className="bad">Obetalt över 30 dagar</span> : null}
            <form action={subsidyAction.bind(null, id, s.id)} className="row"><input type="hidden" name="date" value={t} />{bank}<button className="secondary">Bidrag mottaget</button></form></span> : <span className="good">betalt {s.subsidy_paid_on}</span>}</> : <span className="muted">–</span>}</td></tr>)}
          {!o.sales.length && <tr><td colSpan={5} className="muted">Ingen försäljning.</td></tr>}</tbody></table>
      <h2>Linsabonnemang</h2>
      <table className="small"><thead><tr><th>Kund</th><th>Köpt</th><th className="num">Pris</th><th>Leveranser</th></tr></thead>
        <tbody>{o.subs.map((s) => <tr key={s.id} className="op-sub" data-customer={s.customer}><td>{s.customer}</td><td>{s.sold_on}</td><td className="num">{kr(s.gross)}</td>
          <td><span className="op-delivered">{s.delivered}</span> av {s.deliveries} {s.delivered < s.deliveries && <form action={deliverAction.bind(null, id, s.id)}><input type="hidden" name="date" value={t} /><button className="secondary">Leverera</button></form>}</td></tr>)}
          {!o.subs.length && <tr><td colSpan={4} className="muted">Inga abonnemang.</td></tr>}</tbody></table>
      <form action={subAction.bind(null, id)} className="row op-subnew">
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" />
        <input name="deliveries" placeholder="Leveranser" defaultValue="4" inputMode="numeric" required aria-label="Antal leveranser" style={{ maxWidth: '5rem' }} />
        <input type="date" name="sold_on" defaultValue={t} aria-label="Datum" />
        <input name="gross" placeholder="Pris inkl. moms (kr)" inputMode="decimal" required aria-label="Pris" />
        {bank}<button className="secondary">Sälj linsabonnemang</button>
      </form>
    </div>
  );
}
