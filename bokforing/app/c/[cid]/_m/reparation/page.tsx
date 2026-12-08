import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/repair';
import { CATEGORIES, SELL_AFTER_DAYS, UNCOLLECTED_DAYS, rateOf } from '@/lib/repair';
import { collectAction, notifyAction, orderAction, sellAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Reparation({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Reparationer</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Reparation av cyklar, skor, lädervaror, kläder och hushållslinne har 12 % moms, övriga reparationer och nya varor 25 %. Saker som inte har hämtats inom {UNCOLLECTED_DAYS} dagar markeras.
        En ej uthämtad sak får säljas {SELL_AFTER_DAYS} dagar efter att kunden har underrättats – reparationspriset intäktsförs och ett överskott bokas som skuld till kunden.</p>
      <h2>Ny order</h2>
      <form action={orderAction.bind(null, id)} className="row rp-new">
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" /><input name="item" placeholder="Sak" maxLength={200} required aria-label="Sak" />
        <select name="category" aria-label="Typ">{Object.entries(CATEGORIES).map(([k, [l, r]]) => <option key={k} value={k}>{l} ({r} %)</option>)}</select>
        <input name="price" placeholder="Pris inkl. moms" inputMode="decimal" required aria-label="Pris" /><input type="date" name="received_on" defaultValue={t} aria-label="Inlämnad" />
        <button>Spara order</button>
      </form>
      {o.orders.length > 0 && <table><thead><tr><th>Nr</th><th>Kund</th><th>Sak</th><th className="num">Pris</th><th>Inlämnad</th><th>Status</th><th></th></tr></thead>
        <tbody>{o.orders.map((r) => <tr key={r.id} className="rp-row" data-item={r.item}>
          <td>{r.id}</td><td>{r.customer}</td><td>{r.item} <span className="muted small">{CATEGORIES[r.category][0]} {rateOf(r.category)} %</span></td><td className="num">{kr(r.price)}</td><td>{r.received_on}</td>
          <td>{r.collected_on ? <span className="good small">Hämtad {r.collected_on}</span> : r.sold_on ? <span className="small">Såld {r.sold_on} för {kr(r.sale_price ?? 0)}{r.surplus ? `, överskott ${kr(r.surplus)}` : ''}</span> :
            <>{r.uncollected && <span className="bad rp-late">Ej hämtad</span>}{r.notified_on && <span className="small"> Underrättad {r.notified_on}, säljbar från {r.sellFrom}</span>}</>}</td>
          <td>{r.open && <div className="row">
            <form action={collectAction.bind(null, id, r.id)} className="row rp-collect"><input name="goods" placeholder="Varor inkl. moms" inputMode="decimal" aria-label="Varor" style={{ maxWidth: '8rem' }} />
              <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} /><input type="hidden" name="date" value={t} /><button className="secondary">Hämtad</button></form>
            {!r.notified_on && r.uncollected && <form action={notifyAction.bind(null, id, r.id)} className="row rp-notify"><input type="date" name="date" defaultValue={t} aria-label="Underrättad" /><button className="secondary">Kunden underrättad</button></form>}
            {r.sellable && <form action={sellAction.bind(null, id, r.id)} className="row rp-sell"><input name="sale_price" placeholder="Försäljningspris" inputMode="decimal" aria-label="Försäljningspris" style={{ maxWidth: '8rem' }} />
              <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} /><input type="hidden" name="date" value={t} /><button className="secondary">Sälj</button></form>}
          </div>}</td>
        </tr>)}</tbody></table>}
      {!o.orders.length && <p className="muted">Inga order.</p>}
    </div>
  );
}
