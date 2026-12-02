import Link from 'next/link';
import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { RESULT, type Result } from '@/lib/asset-count';
import { overview } from '@/lib/services/asset-count';
import { closeAction, detailsAction, markAction, scrapAction, startAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function AssetCount({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company, user } = await requireCompany(cid, { perm: 'ledger' });
  const sp = await searchParams;
  const o = await overview(company.id, Number(sp.inventering) || null);
  const id = company.id, c = o.count, s = o.summary;
  return (
    <div style={{ maxWidth: 1100 }}>
      <h1>Inventering av inventarier</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Kontrollera att tillgångarna i anläggningsregistret finns och var de står. Ge varje tillgång ett inventarienummer och skriv ut <Link href={`/c/${id}/anlaggningar/inventering/etiketter`}>QR-etiketter</Link> –
        när etiketten skannas med mobilen markeras tillgången som funnen. Saknade tillgångar utrangeras efter beslut, och protokollet skickas för signering.</p>
      {!c || c.status === 'closed' ? <form action={startAction.bind(null, id)} className="row card"><label>Inventeringsdag<input type="date" name="date" defaultValue={today()} /></label><div><button>Påbörja inventering</button></div></form> : null}
      {c && <section className="card stack ac-count" data-status={c.status}>
        <h2 style={{ marginTop: 0 }}>Inventering {c.date} – {c.status === 'open' ? 'pågår' : 'avslutad'}</h2>
        <p className="small ac-summary">{s.found} finns · {s.missing} saknas · {s.damaged} skadade · <span className="ac-unchecked">{s.unchecked}</span> kvar att kontrollera av {s.total}{s.missing ? ` · bokfört värde saknade ${kr(s.missingBook)} kr` : ''}</p>
        <table className="ac-items"><thead><tr><th>Nr</th><th>Tillgång</th><th>Plats</th><th>Ansvarig</th><th className="num">Bokfört värde</th><th>Resultat</th></tr></thead>
          <tbody>{o.items.map((i) => <tr key={i.asset_id} className="ac-item" data-name={i.name} data-result={i.result ?? ''}><td>{i.tag}</td><td>{i.name}</td><td>{i.location}</td><td className="small">{i.responsible}</td><td className="num">{kr(i.book)}</td>
            <td>{c.status === 'open' ? <form action={markAction.bind(null, id, c.id, i.asset_id)} className="row" style={{ gap: '.25rem' }}>
              <select name="result" defaultValue={i.result ?? 'found'}>{(Object.keys(RESULT) as Result[]).map((r) => <option key={r} value={r}>{RESULT[r]}</option>)}</select>
              <input name="note" defaultValue={i.note} placeholder="Anteckning" style={{ width: '9rem' }} /><button className="link">Spara</button></form> : <span className="small">{i.result ? RESULT[i.result] : '–'}{i.note && ` – ${i.note}`}{i.status === 'disposed' && ' (utrangerad)'}</span>}</td></tr>)}</tbody></table>
        {c.status === 'open' ? <form action={closeAction.bind(null, id, c.id)} className="row">
          <label>Undertecknare<input name="signer_name" defaultValue={user.name} required /></label><label>E-post<input name="signer_email" type="email" defaultValue={user.email} required /></label>
          <div><button>Avsluta och skicka protokollet</button></div></form>
          : <div className="row">{c.document_id && <Link href={`/c/${id}/dokument/${c.document_id}`}>Protokollet</Link>}
            {o.items.some((i) => i.result === 'missing' && i.status === 'active') && <form action={scrapAction.bind(null, id, c.id)} className="row"><label>Datum<input type="date" name="date" defaultValue={c.date} /></label><button className="danger">Utrangera saknade tillgångar</button></form>}</div>}
      </section>}

      <h2>Inventarienummer, plats och ansvarig</h2>
      <table className="small ac-assets"><tbody>{o.assets.map((a) => <tr key={a.id} data-name={a.name}><td>{a.name}</td><td><form action={detailsAction.bind(null, id, a.id)} className="row" style={{ gap: '.25rem' }}>
        <input name="tag" defaultValue={a.tag} placeholder="Nr" style={{ width: '6rem' }} /><input name="location" defaultValue={a.location} placeholder="Plats" /><input name="responsible" defaultValue={a.responsible} placeholder="Ansvarig" /><button className="link">Spara</button></form></td></tr>)}</tbody></table>
      {o.counts.length > 1 && <p className="small">Tidigare: {o.counts.map((x) => <Link key={x.id} href={`?inventering=${x.id}`} style={{ marginRight: '.5rem' }}>{x.date}</Link>)}</p>}
    </div>
  );
}
