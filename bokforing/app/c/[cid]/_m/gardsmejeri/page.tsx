import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/dairy';
import { batchAction, decideAction, milkAction, saleAction } from './actions';
const kg = (n: number) => String(n).replace('.', ',');

export const dynamic = 'force-dynamic';

export default async function Gardsmejeri({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Gårdsmejeri</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Mjölk köps med 12 % moms. Varje ystad batch läggs i lager till tillverkningskostnaden och lagras tills den är mogen. Efter godkänd kvalitetskontroll får osten säljas med 12 % moms och
        lagervärdet förs över till kostnad i takt med försäljningen. En kasserad batch skrivs ned.</p>
      <h2>Köp mjölk</h2>
      <form action={milkAction.bind(null, id)} className="row fd-milk">
        <input name="supplier" placeholder="Leverantör" maxLength={200} required aria-label="Leverantör" /><input name="litres" placeholder="Liter" inputMode="decimal" required aria-label="Liter" />
        <input name="net" placeholder="Belopp exkl. moms" inputMode="decimal" required aria-label="Belopp" /><input type="date" name="day" defaultValue={t} aria-label="Inköpsdatum" />
        <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} /><button>Bokför inköp</button>
      </form>
      <h2>Ny batch</h2>
      <form action={batchAction.bind(null, id)} className="row fd-batch">
        <input name="cheese" placeholder="Ost" maxLength={200} required aria-label="Ost" /><input type="date" name="made_on" defaultValue={t} aria-label="Ystdatum" />
        <input name="ripen_days" placeholder="Lagringstid (dagar)" inputMode="numeric" required aria-label="Lagringstid" /><input name="kg" placeholder="Kilo" inputMode="decimal" required aria-label="Kilo" />
        <input name="cost" placeholder="Tillverkningskostnad" inputMode="decimal" required aria-label="Tillverkningskostnad" /><button>Lägg i lager</button>
      </form>
      {o.batches.length > 0 && <table><thead><tr><th>Ost</th><th>Ystad</th><th>Färdig</th><th className="num">Kvar</th><th className="num">Lagervärde</th><th>Status</th><th></th></tr></thead>
        <tbody>{o.batches.map((b) => <tr key={b.id} className="fd-row" data-cheese={b.cheese}>
          <td>{b.cheese}</td><td>{b.made_on}</td><td>{b.ready}{b.ripe && <span className="bad fd-ripe"> Kontrollera</span>}</td><td className="num fd-left">{kg(b.left)} kg</td><td className="num fd-value">{kr(b.value)}</td>
          <td className="fd-status">{b.status === 'approved' ? 'Godkänd' : b.status === 'rejected' ? 'Kasserad' : 'Lagras'}</td>
          <td>{b.status === 'ripening' && <form action={decideAction.bind(null, id, b.id)} className="row fd-decide"><input type="hidden" name="date" value={t} />
            <select name="decision" aria-label="Bedömning"><option value="approve">Godkänn</option><option value="reject">Kassera</option></select><button className="secondary">Spara</button></form>}
            {b.status === 'approved' && b.left > 0 && <form action={saleAction.bind(null, id, b.id)} className="row fd-sale">
              <input name="buyer" placeholder="Köpare" maxLength={200} required aria-label="Köpare" /><input name="kg" placeholder="Kilo" inputMode="decimal" required aria-label="Kilo" style={{ maxWidth: '5rem' }} />
              <input name="net" placeholder="Belopp exkl. moms" inputMode="decimal" required aria-label="Belopp" style={{ maxWidth: '8rem' }} /><input type="hidden" name="day" value={t} /><button className="secondary">Sälj</button></form>}</td>
        </tr>)}</tbody></table>}
      {!o.batches.length && <p className="muted">Inga batcher.</p>}
      {o.sales.length > 0 && <><h2>Försäljning</h2><table><thead><tr><th>Datum</th><th>Ost</th><th>Köpare</th><th className="num">Kilo</th><th className="num">Belopp</th></tr></thead>
        <tbody>{o.sales.map((s) => <tr key={s.id}><td>{s.day}</td><td>{s.cheese}</td><td>{s.buyer}</td><td className="num">{kg(s.kg)}</td><td className="num">{kr(s.net)}</td></tr>)}</tbody></table></>}
      {o.milk.length > 0 && <><h2>Mjölkinköp</h2><table><thead><tr><th>Datum</th><th>Leverantör</th><th className="num">Liter</th><th className="num">Belopp</th></tr></thead>
        <tbody>{o.milk.map((m) => <tr key={m.id}><td>{m.day}</td><td>{m.supplier}</td><td className="num">{kg(m.litres)}</td><td className="num">{kr(m.net)}</td></tr>)}</tbody></table></>}
    </div>
  );
}
