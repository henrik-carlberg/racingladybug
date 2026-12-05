import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/pharmacy';
import { dayAction, settleAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Pharmacy({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const sp = await searchParams;
  const month = typeof sp.month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) ? sp.month : today().slice(0, 7);
  const o = await overview(company.id, month);
  const id = company.id;
  const f = (name: string, label: string) => <label className="small">{label}<input name={name} inputMode="decimal" style={{ maxWidth: '7rem' }} /></label>;
  return (
    <div style={{ maxWidth: 1200 }}>
      <h1>Apotek</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Receptbelagda läkemedel som lämnas ut mot recept är undantagna från moms, men apoteket får ändå dra av ingående moms. Inom högkostnadsskyddet betalar kunden sin egenavgift och regionen resten –
        regionens del bokförs som fordran och stäms av när regionen betalar. Receptfria läkemedel och handelsvaror har 25 % moms. Ange inköpsvärdet per grupp för att se bruttomarginalen.</p>
      <form className="row small" method="get"><input type="month" name="month" defaultValue={month} aria-label="Månad" /><button className="secondary">Visa</button></form>
      <h2>Dagskassa</h2>
      <form action={dayAction.bind(null, id)} className="card row ph-day">
        <label className="small">Datum<input type="date" name="day" defaultValue={today()} required /></label>
        {f('rx_patient', 'Recept, kundens egenavgift')}{f('rx_region', 'Recept, regionens del')}{f('otc', 'Receptfritt inkl. moms')}{f('goods', 'Handelsvaror inkl. moms')}
        {f('rx_cost', 'Inköp recept')}{f('otc_cost', 'Inköp receptfritt')}{f('goods_cost', 'Inköp handelsvaror')}
        <label className="small">Bankkonto<input name="bank_account" defaultValue="1930" inputMode="numeric" style={{ maxWidth: '5rem' }} /></label>
        <button>Bokför dag</button>
      </form>
      <h2>Marginal {month}</h2>
      <table className="small"><thead><tr><th>Grupp</th><th className="num">Försäljning exkl. moms</th><th className="num">Bruttomarginal</th><th className="num">%</th></tr></thead>
        <tbody>{o.groups.map((g) => <tr key={g.key} className="ph-group" data-key={g.key}><td>{g.label}</td><td className="num ph-revenue">{kr(g.revenue)}</td><td className="num">{kr(g.margin)}</td><td className="num ph-pct">{String(g.pct).replace('.', ',')} %</td></tr>)}</tbody></table>
      <h2>Regionen</h2>
      <p className="small">Regionens del {month}: <b className="ph-region">{kr(o.regionDue)}</b> kr · total fordran på regionen <b className="ph-receivable">{kr(o.receivable)}</b> kr</p>
      {o.settled ? <p className="small good ph-settled">Avräknad {o.settled.paid_on}: {kr(o.settled.amount)} kr av {kr(o.settled.expected)} kr</p> : o.regionDue > 0 &&
        <form action={settleAction.bind(null, id)} className="row ph-settle">
          <input type="hidden" name="period" value={month} />
          <input name="amount" placeholder="Utbetalt (kr)" inputMode="decimal" required aria-label="Utbetalt belopp" style={{ maxWidth: '8rem' }} />
          <input type="date" name="paid_on" defaultValue={today()} aria-label="Datum" />
          <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />
          <button className="secondary">Bokför utbetalning</button>
        </form>}
      {o.days.length > 0 && <><h2>Dagar</h2>
        <table className="small"><thead><tr><th>Datum</th><th className="num">Egenavgift</th><th className="num">Regionen</th><th className="num">Receptfritt</th><th className="num">Handelsvaror</th></tr></thead>
          <tbody>{o.days.map((d) => <tr key={d.id}><td>{d.voucher_id ? <a href={`/c/${id}/verifikationer/${d.voucher_id}`}>{d.day}</a> : d.day}</td><td className="num">{kr(d.rx_patient)}</td><td className="num">{kr(d.rx_region)}</td><td className="num">{kr(d.otc)}</td><td className="num">{kr(d.goods)}</td></tr>)}</tbody></table></>}
    </div>
  );
}
