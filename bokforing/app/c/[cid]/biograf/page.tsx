import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/cinema';
import { filmAction, screeningAction, settleAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Biograf({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Biograf och teater</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Biljetter till biograf, teater och konsert har 6 % moms. I kiosken har livsmedel som godis, popcorn och läsk 12 % och övriga varor 25 %. Filmhyran till distributören är en procent av biljettintäkterna exklusive moms,
        men lägst minimigarantin för varje vecka filmen visas. Distributören debiterar 25 % moms på filmhyran. När en vecka är avräknad går det inte att lägga till fler föreställningar den veckan.</p>
      {o.films.map((f) => <section key={f.id} className="ci-film" data-title={f.title}>
        <h2>{f.title} <span className="muted small">{f.distributor} · {f.rental_pct.toString().replace('.', ',')} % · minimigaranti {kr(f.min_guarantee)} kr/vecka</span></h2>
        <table className="small"><thead><tr><th>Vecka</th><th className="num">Föreställningar</th><th className="num">Biljetter</th><th className="num">Biljettintäkt exkl. moms</th><th className="num">Filmhyra</th><th></th></tr></thead>
          <tbody>{f.weeks.map((w) => <tr key={w.week_start} className="ci-week" data-week={w.week_start} data-due={w.due ? '1' : '0'}>
            <td>{w.week_start}</td><td className="num">{w.screenings}</td><td className="num">{w.tickets}</td><td className="num">{kr(w.ticket_net)}</td><td className="num ci-rental">{kr(w.rental)}</td>
            <td>{w.settled ? <span className="good">Avräknad</span> : w.ended ? <form action={settleAction.bind(null, id, f.id)}><input type="hidden" name="week_start" value={w.week_start} /><button className="secondary">Avräkna vecka</button></form> : <span className="muted">Pågår</span>}</td></tr>)}
            {!f.weeks.length && <tr><td colSpan={6} className="muted">Inga föreställningar.</td></tr>}</tbody></table>
        <form action={screeningAction.bind(null, id, f.id)} className="row ci-screen">
          <input type="date" name="day" defaultValue={t} aria-label="Datum" />
          <input name="tickets" placeholder="Biljetter (st)" inputMode="numeric" required aria-label="Antal biljetter" style={{ maxWidth: '6rem' }} />
          <input name="ticket_gross" placeholder="Biljetter inkl. moms (kr)" inputMode="decimal" aria-label="Biljettintäkt" />
          <input name="kiosk12" placeholder="Kiosk 12 % (kr)" inputMode="decimal" aria-label="Kiosk 12 %" style={{ maxWidth: '8rem' }} />
          <input name="kiosk25" placeholder="Kiosk 25 % (kr)" inputMode="decimal" aria-label="Kiosk 25 %" style={{ maxWidth: '8rem' }} />
          {bank}<button className="secondary">Bokför föreställning</button>
        </form>
      </section>)}
      {!o.films.length && <p className="muted">Inga filmer eller föreställningar än.</p>}
      <h2>Ny film eller föreställning</h2>
      <form action={filmAction.bind(null, id)} className="row ci-new">
        <input name="title" placeholder="Titel" maxLength={200} required aria-label="Titel" />
        <input name="distributor" placeholder="Distributör" maxLength={200} required aria-label="Distributör" />
        <input name="rental_pct" placeholder="Filmhyra %" inputMode="decimal" required aria-label="Filmhyra i procent" style={{ maxWidth: '6rem' }} />
        <input name="min_guarantee" placeholder="Minimigaranti/vecka (kr)" inputMode="decimal" aria-label="Minimigaranti" />
        <button>Lägg till</button>
      </form>
    </div>
  );
}
