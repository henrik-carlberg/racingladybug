import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/pawn';
import { auctionAction, extendAction, lendAction, redeemAction, surplusAction } from './actions';

export const dynamic = 'force-dynamic';
const STATUS = { open: 'Löpande', redeemed: 'Inlöst', auctioned: 'Auktionerad' } as const;

export default async function Pawn({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id;
  const t = today();
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Pantbank</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Lån mot pant är en finansiell tjänst utan moms. Räntan tas ut per påbörjad månad och betalas vid inlösen eller förlängning. Efter förfallodagen får panten säljas på auktion.
        Blir det överskott efter lån, ränta och kostnader tillhör det pantsättaren och bokförs som skuld – lyfts det inte inom tre år tillfaller det pantbanken. Pantsättaren är inte personligt betalningsansvarig, så ett underskott är en kreditförlust.</p>
      <div className="row small"><span>Utlånat <b className="pb-outstanding">{kr(o.outstanding)}</b> kr</span><span>Upplupen ränta <b className="pb-accrued">{kr(o.accrued)}</b> kr</span><span>Skuld till pantsättare <b className="pb-surplus">{kr(o.surplusDebt)}</b> kr</span></div>
      <h2>Nytt lån</h2>
      <form action={lendAction.bind(null, id)} className="card row pb-new">
        <input name="number" placeholder="Lånenummer" maxLength={40} required aria-label="Lånenummer" style={{ maxWidth: '7rem' }} />
        <input name="item" placeholder="Pant" maxLength={200} required aria-label="Pant" />
        <input name="valuation" placeholder="Värdering (kr)" inputMode="decimal" required aria-label="Värdering" style={{ maxWidth: '7rem' }} />
        <input name="principal" placeholder="Lån (kr)" inputMode="decimal" required aria-label="Lånebelopp" style={{ maxWidth: '7rem' }} />
        <label className="small">Ränta %/mån<input name="monthly_rate" defaultValue="2,5" inputMode="decimal" style={{ maxWidth: '4rem' }} /></label>
        <label className="small">Månader<input name="months" defaultValue="3" inputMode="numeric" style={{ maxWidth: '3rem' }} /></label>
        <label className="small">Datum<input type="date" name="lent_on" defaultValue={t} required /></label>
        {bank}
        <button>Betala ut</button>
      </form>
      <h2>Lån</h2>
      <table className="small"><thead><tr><th>Lån</th><th className="num">Lån</th><th>Förfaller</th><th>Status</th><th>Åtgärd</th></tr></thead>
        <tbody>{o.loans.map((l) => <tr key={l.id} className="pb-loan" data-number={l.number} data-overdue={l.overdue ? '1' : '0'} data-soon={l.dueSoon ? '1' : '0'}>
          <td><b>{l.number}</b> {l.item}<div className="muted">värdering {kr(l.valuation)} kr · {String(l.monthly_rate).replace('.', ',')} %/mån</div></td>
          <td className="num">{kr(l.principal)}</td>
          <td>{l.due_on}{l.overdue ? <div className="bad">Förfallen</div> : l.dueSoon ? <div className="bad">Förfaller snart</div> : null}</td>
          <td className="pb-status">{STATUS[l.status]}{l.status === 'open' ? <div className="muted">ränta hittills {kr(l.accrued)} kr</div> : null}
            {l.status === 'auctioned' ? <div className="muted">{kr(l.sale_price)} kr{l.surplus ? ` · överskott ${kr(l.surplus)} kr` : ''}{l.loss ? ` · förlust ${kr(l.loss)} kr` : ''}</div> : null}</td>
          <td>{l.status === 'open' ? <div className="row">
              <form action={redeemAction.bind(null, id, l.id)} className="row"><input type="hidden" name="date" value={t < l.interest_from ? l.interest_from : t} />{bank}<button className="secondary">Lös in</button></form>
              <form action={extendAction.bind(null, id, l.id)} className="row"><input type="hidden" name="date" value={t < l.interest_from ? l.interest_from : t} /><input name="months" defaultValue="3" aria-label="Månader" style={{ maxWidth: '3rem' }} />{bank}<button className="secondary">Förläng</button></form>
              {l.overdue && <form action={auctionAction.bind(null, id, l.id)} className="row"><input type="hidden" name="date" value={t} /><input name="proceeds" placeholder="Nettointäkt (kr)" inputMode="decimal" required aria-label="Nettointäkt" style={{ maxWidth: '8rem' }} />{bank}<button>Auktion</button></form>}
            </div> : l.surplus && !l.surplus_settled_on ? <div className="row">
              <form action={surplusAction.bind(null, id, l.id)} className="row"><input type="hidden" name="how" value="paid" /><input type="hidden" name="date" value={t} />{bank}<button className="secondary">Betala ut överskott</button></form>
              {l.forfeitOn && l.forfeitOn <= t ? <form action={surplusAction.bind(null, id, l.id)}><input type="hidden" name="how" value="forfeited" /><input type="hidden" name="date" value={t} /><button className="secondary">Preskribera</button></form> : <span className="muted">Preskriberas {l.forfeitOn}</span>}
            </div> : l.surplus_settled_on ? <span className="good">Överskott {l.surplus_settlement === 'paid' ? 'utbetalt' : 'preskriberat'} {l.surplus_settled_on}</span> : null}</td>
        </tr>)}
          {!o.loans.length && <tr><td colSpan={5} className="muted">Inga lån.</td></tr>}</tbody></table>
    </div>
  );
}
