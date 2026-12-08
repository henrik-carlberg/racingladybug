import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/media';
import { KINDS, PUBLISH_WARN_DAYS } from '@/lib/media';
import { adAction, episodeAction, feeAction, freelancerAction, ftaxAction, publishAction } from './actions';

export const dynamic = 'force-dynamic';
const STATUS = { ok: 'Kontrollerad', missing: 'Saknas', recheck: 'Kontrollera igen' } as const;

export default async function Media({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const kind = <select name="kind" defaultValue="se" aria-label="Var finns köparen">{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>;
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Podd och media</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Annonser till svenska företag har 25 % moms. EU-företag med momsregistreringsnummer faktureras med omvänd skattskyldighet, och köpare utanför EU utan svensk moms.
        Sponsring per avsnitt bokas som förutbetald intäkt och intäktsförs när avsnittet publiceras – avsnitt som inte publicerats {PUBLISH_WARN_DAYS} dagar efter fakturan markeras.
        Frilansare måste ha kontrollerad F-skatt, annars ska ersättningen betalas som lön.</p>
      <h2>Annonser</h2>
      <form action={adAction.bind(null, id)} className="row md-ad">
        <input name="advertiser" placeholder="Annonsör" maxLength={200} required aria-label="Annonsör" />{kind}<input name="vat_no" placeholder="Momsreg.nr (EU)" maxLength={20} aria-label="Momsregistreringsnummer" />
        <input name="net" placeholder="Belopp exkl. moms" inputMode="decimal" required aria-label="Belopp" /><input type="date" name="day" defaultValue={t} aria-label="Fakturadatum" /><button>Fakturera annons</button>
      </form>
      <table className="small"><thead><tr><th>Dag</th><th>Annonsör</th><th>Köpare</th><th className="num">Netto</th><th className="num">Moms</th></tr></thead>
        <tbody>{o.ads.map((a) => <tr key={a.id} className="md-arow" data-advertiser={a.advertiser}><td>{a.day}</td><td>{a.advertiser}</td><td>{KINDS[a.kind]}</td><td className="num">{kr(a.net)}</td><td className="num md-vat">{kr(a.vat)}</td></tr>)}</tbody></table>
      <h2>Sponsrade avsnitt</h2>
      <form action={episodeAction.bind(null, id)} className="row md-ep">
        <input name="title" placeholder="Avsnitt" maxLength={200} required aria-label="Avsnitt" /><input name="sponsor" placeholder="Sponsor" maxLength={200} required aria-label="Sponsor" />{kind}
        <input name="vat_no" placeholder="Momsreg.nr (EU)" maxLength={20} aria-label="Momsregistreringsnummer" /><input name="net" placeholder="Sponsring exkl. moms" inputMode="decimal" required aria-label="Belopp" />
        <input type="date" name="invoiced_on" defaultValue={t} aria-label="Fakturadatum" /><button className="secondary">Fakturera sponsring</button>
      </form>
      <p className="small">Förutbetald sponsring: <strong className="md-deferred">{kr(o.deferred)}</strong> kr</p>
      <table className="small"><thead><tr><th>Avsnitt</th><th>Sponsor</th><th className="num">Netto</th><th>Fakturerad</th><th></th></tr></thead>
        <tbody>{o.episodes.map((e) => <tr key={e.id} className="md-erow" data-title={e.title}><td>{e.title}</td><td>{e.sponsor}</td><td className="num">{kr(e.net)}</td>
          <td>{e.invoiced_on}{e.late && <span className="bad md-late"> Inte publicerat efter {PUBLISH_WARN_DAYS} dagar</span>}</td>
          <td>{e.published_on ? <span className="good">Publicerat {e.published_on}</span> : <form action={publishAction.bind(null, id, e.id)}><input type="hidden" name="date" value={t} /><button className="secondary">Publicerat</button></form>}</td></tr>)}</tbody></table>
      <h2>Frilansare</h2>
      <form action={freelancerAction.bind(null, id)} className="row md-fl">
        <input name="name" placeholder="Namn" maxLength={200} required aria-label="Namn" /><input name="orgnr" placeholder="Org.nr/personnr (10 siffror)" maxLength={20} required aria-label="Organisationsnummer" />
        <label className="small"><input type="checkbox" name="f_tax" /> F-skatt kontrollerad</label><label className="small"><input type="checkbox" name="vat_registered" /> Momsregistrerad</label>
        <button className="secondary">Lägg till frilansare</button>
      </form>
      <table className="small"><thead><tr><th>Namn</th><th>F-skatt</th><th className="num">Arvoden i år</th><th></th></tr></thead>
        <tbody>{o.freelancers.map((f) => <tr key={f.id} className="md-frow" data-name={f.name}><td>{f.name} <span className="muted">{f.orgnr}</span></td>
          <td className={f.status === 'ok' ? 'good' : 'bad'}>{STATUS[f.status]}{f.f_tax_checked_on && ` (${f.f_tax_checked_on})`}
            <form action={ftaxAction.bind(null, id, f.id)} className="row md-ftax"><label className="small"><input type="checkbox" name="f_tax" defaultChecked={f.f_tax} /> Godkänd för F-skatt</label><button className="secondary">Kontrollerad idag</button></form></td>
          <td className="num">{kr(f.year)}</td>
          <td><form action={feeAction.bind(null, id, f.id)} className="row md-fee"><input name="description" placeholder="Uppdrag" maxLength={200} aria-label="Uppdrag" /><input name="net" placeholder="Arvode exkl. moms" inputMode="decimal" aria-label="Arvode" style={{ maxWidth: '8rem' }} />
            <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} /><input type="hidden" name="day" value={t} /><button className="secondary">Betala arvode</button></form></td></tr>)}</tbody></table>
    </div>
  );
}
