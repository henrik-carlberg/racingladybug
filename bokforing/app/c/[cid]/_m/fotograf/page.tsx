import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/photographer';
import { assignmentAction, deliverAction, licenceAction, recognizeAction, saleAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Fotograf({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Fotograf</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Fotouppdrag har 25 % moms och handpenningen momsbeläggs när den betalas. Fotografier som räknas som konstverk (egna, signerade, högst 30 exemplar) säljs med 12 % moms.
        Upplåtelse av rätt till bilder har 6 % moms, utom för reklam (25 %); licensen faktureras i förskott och fördelas över licenstiden. Uthyrning av utrustning har 25 % moms.</p>
      <div className="row small"><span>Handpenningar <b className="ph-deposits">{kr(o.deposits)}</b> kr</span><span>Förutbetalda licenser <b className="ph-deferred">{kr(o.deferred)}</b> kr</span></div>
      <h2>Uppdrag</h2>
      <form action={assignmentAction.bind(null, id)} className="row ph-new">
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" />
        <input name="title" placeholder="Uppdrag, t.ex. bröllop" maxLength={200} required aria-label="Uppdrag" />
        <input type="date" name="shoot_on" defaultValue={t} aria-label="Fotodatum" />
        <input name="net" placeholder="Pris exkl. moms (kr)" inputMode="decimal" required aria-label="Pris" />
        <input name="deposit" placeholder="Handpenning inkl. moms (kr)" inputMode="decimal" aria-label="Handpenning" />
        {bank}<button>Boka uppdrag</button>
      </form>
      <table className="small"><thead><tr><th>Datum</th><th>Kund</th><th>Uppdrag</th><th className="num">Pris exkl. moms</th><th className="num">Handpenning</th><th></th></tr></thead>
        <tbody>{o.assignments.map((a) => <tr key={a.id} className="ph-asg" data-title={a.title}><td>{a.shoot_on}</td><td>{a.customer}</td><td>{a.title}</td><td className="num">{kr(a.net)}</td><td className="num">{kr(a.deposit)}</td>
          <td>{a.delivered_on ? <span className="good">Levererat {a.delivered_on}</span> : <form action={deliverAction.bind(null, id, a.id)}><input type="hidden" name="date" value={t} /><button className="secondary">Leverera och fakturera</button></form>}</td></tr>)}
          {!o.assignments.length && <tr><td colSpan={6} className="muted">Inga uppdrag.</td></tr>}</tbody></table>
      <h2>Bildlicenser</h2>
      <form action={licenceAction.bind(null, id)} className="row ph-licnew">
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" />
        <input name="title" placeholder="Bilder" maxLength={200} required aria-label="Bilder" />
        <label className="row"><input type="checkbox" name="advertising" /> Reklam</label>
        <input type="date" name="start_on" defaultValue={t} aria-label="Startdatum" />
        <input name="months" defaultValue="12" inputMode="numeric" aria-label="Månader" style={{ maxWidth: '5rem' }} />
        <input name="net" placeholder="Licensavgift exkl. moms (kr)" inputMode="decimal" required aria-label="Licensavgift" />
        <button className="secondary">Fakturera licens</button>
      </form>
      <table className="small"><thead><tr><th>Kund</th><th>Bilder</th><th>Moms</th><th>Start</th><th>Intäktsfört</th><th className="num">Kvar</th><th></th></tr></thead>
        <tbody>{o.licences.map((l) => <tr key={l.id} className="ph-lic" data-title={l.title}><td>{l.customer}</td><td>{l.title}</td><td>{l.advertising ? '25 % (reklam)' : '6 %'}</td><td>{l.start_on}</td><td>{l.recognized} av {l.months}</td>
          <td className="num ph-left">{kr(l.left)}</td>
          <td>{l.due ? <form action={recognizeAction.bind(null, id, l.id)}><button className="secondary">Intäktsför {kr(l.nextAmount)} kr</button></form> : l.next ? <span className="muted">Nästa {l.next}</span> : <span className="good">Klar</span>}</td></tr>)}
          {!o.licences.length && <tr><td colSpan={7} className="muted">Inga licenser.</td></tr>}</tbody></table>
      <h2>Konstfotografier och uthyrning</h2>
      <form action={saleAction.bind(null, id)} className="row ph-sale">
        <select name="kind" aria-label="Typ"><option value="art">Konstfotografi (12 %)</option><option value="rental">Uthyrning utrustning (25 %)</option></select>
        <input type="date" name="day" defaultValue={t} aria-label="Datum" />
        <input name="description" placeholder="Beskrivning" maxLength={200} required aria-label="Beskrivning" />
        <input name="gross" placeholder="Belopp inkl. moms (kr)" inputMode="decimal" required aria-label="Belopp" />
        {bank}<button className="secondary">Bokför försäljning</button>
      </form>
      <table className="small"><tbody>{o.sales.map((s) => <tr key={s.id}><td>{s.day}</td><td>{s.kind === 'art' ? 'Konstfotografi' : 'Uthyrning'}</td><td>{s.description}</td><td className="num">{kr(s.gross)}</td></tr>)}</tbody></table>
    </div>
  );
}
