import Link from 'next/link';
import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { STATUS } from '@/lib/account-specs';
import { overview, prevPeriodOf } from '@/lib/services/account-specs';
import { copyAction, linesAction, prepareAction, requiredAction, reviewAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function AccountSpecs({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const sp = await searchParams;
  const def = prevPeriodOf(today().slice(0, 7));
  const period = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(sp.period ?? '')) ? String(sp.period) : def;
  const o = await overview(company.id, period);
  const id = company.id, sel = Number(sp.konto) || null;
  const r = o.rows.find((x) => x.account === sel) ?? null;
  return (
    <div style={{ maxWidth: 1100 }}>
      <h1>Kontospecifikationer {period}</h1>
      <Flash searchParams={searchParams} />
      <form className="row card"><label>Månad<input name="period" defaultValue={period} style={{ width: '7rem' }} /></label><div><button className="secondary">Visa</button></div></form>
      <p className="small">Varje balanskonto med saldo vid månadens slut ska kunna specificeras: vad saldot består av och var underlaget finns. Specifikationen ska summera till huvudbokens saldo, upprättas av en person och granskas av en annan.
        Markera konton som ska specificeras varje månad – de ingår i kontrollen inför månadsbokslutet. Ändras saldot efter signeringen behöver specifikationen göras om.</p>
      {o.required > 0 && <div className={`card ${o.open ? 'warn' : ''} as-summary`}><strong className="as-open">{o.open}</strong> av {o.required} valda konton saknar granskad specifikation</div>}
      <table className="as-rows"><thead><tr><th>Konto</th><th className="num">Saldo</th><th className="num">Differens</th><th>Status</th><th>Varje månad</th><th></th></tr></thead>
        <tbody>{o.rows.map((x) => <tr key={x.account} className="as-row" data-account={x.account} data-status={x.status}><td>{x.account} {x.name}</td><td className="num">{kr(x.balance)}</td><td className={`num ${x.diff ? 'neg' : ''}`}>{x.diff ? kr(x.diff) : ''}</td>
          <td className="small">{STATUS[x.status]}{x.spec?.preparer && ` · upprättad av ${x.spec.preparer}`}{x.spec?.reviewer && ` · granskad av ${x.spec.reviewer}`}</td>
          <td><form action={requiredAction.bind(null, id, period, x.account, !x.required)}><button className="link">{x.required ? '☑' : '☐'}</button></form></td>
          <td><Link href={`?period=${period}&konto=${x.account}`}>Specificera</Link></td></tr>)}
          {!o.rows.length && <tr><td colSpan={6} className="muted">Inga balanskonton med saldo.</td></tr>}</tbody></table>

      {r && <section className="card stack as-detail" data-account={r.account}>
        <h2 style={{ marginTop: 0 }}>{r.account} {r.name}: saldo {kr(r.balance)} kr</h2>
        <form action={linesAction.bind(null, id, period, r.account)} className="stack">
          {[...r.lines, ...Array(Math.max(3, 8 - r.lines.length)).fill(null)].map((l, i) => <div key={i} className="row" style={{ gap: '.25rem' }}>
            <input name={`d_${i}`} defaultValue={l?.description ?? ''} placeholder="Vad" style={{ flex: '3 1 200px' }} />
            <input name={`r_${i}`} defaultValue={l?.reference ?? ''} placeholder="Underlag (verifikation, avtal, faktura)" style={{ flex: '2 1 160px' }} />
            <input name={`a_${i}`} defaultValue={l ? String(l.amount / 100) : ''} placeholder="Belopp (kredit med minus)" inputMode="decimal" style={{ width: '9rem' }} /></div>)}
          <label>Kommentar<input name="note" defaultValue={r.spec?.note ?? ''} maxLength={1000} /></label>
          <div className="row"><button>Spara specifikationen</button></div>
        </form>
        <p className={`as-diff ${r.diff ? 'warn' : ''}`}>Specificerat {kr(r.balance - r.diff)} kr · differens <strong>{kr(r.diff)}</strong> kr</p>
        <div className="row">
          <form action={copyAction.bind(null, id, period, r.account)}><button className="secondary">Kopiera från förra månaden</button></form>
          <form action={prepareAction.bind(null, id, period, r.account)}><button>Upprätta (signera)</button></form>
          <form action={reviewAction.bind(null, id, period, r.account)}><button>Granska (signera)</button></form>
        </div>
      </section>}
    </div>
  );
}
