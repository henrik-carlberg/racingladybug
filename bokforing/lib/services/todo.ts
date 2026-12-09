import 'server-only';
import { sql } from '@/lib/db';
import { addDays, today } from '@/lib/format';
import { alerts as covenantAlerts } from './covenants';
import { companyDeadlines } from './deadlines';
import { likelyLate } from './forecast';
import { todoCounts as reviewTodos } from './reviews';
import { todoCount as checklistTodos } from './employee-checklists';
import { overview as kpiTargets } from './kpi-targets';
import { todoCounts as rehabTodos } from './rehab';
import { overview as workingTime } from './working-time';
import { overview as timeReports } from './time-reminders';
import { overview as keyItems } from './keys';
import { todoCount as safetyTodos } from './safety-rounds';
import { todoCount as payEquityTodos } from './pay-equity';
import { todoCount as supportTodos } from './employment-support';
import { lateCount as greenLate } from './green-tech';
import { unpaidCount as profitShareUnpaid } from './profit-sharing';
import { pendingReport as dac7Pending } from './platform-reporting';
import { todoCount as postedTodos } from './posted-workers';
import { todoCount as artistTodos } from './artist-tax';
import { reclaimCount as foreignReclaims } from './foreign-tax';
import { todoCount as vatGroupTodos } from './vat-group';
import { todoCount as investorTodos } from './investor-deduction';
import { todoCount as lotteryTodos } from './fundraising';
import { todoCount as travelTodos } from './travel-vmb';
import { todoCount as taxiTodos } from './taxi';
import { todoCount as seaTodos } from './seafarers';
import { todoCount as chairTodos } from './chair-rental';
import { todoCount as athleteTodos } from './athlete-pay';
import { todoCount as scholarshipTodos } from './scholarships';
import { todoCount as crowdTodos } from './crowdfunding';
import { todoCount as staffingTodos } from './staffing';
import { todoCount as leaseTodos } from './land-lease';
import { todoCount as contestTodos } from './contests';
import { todoCount as carTodos } from './car-dealer';
import { todoCount as careTodos } from './healthcare';
import { todoCount as artTodos } from './art-dealer';
import { todoCount as schoolTodos } from './schools';
import { todoCount as homeCareTodos } from './home-care';
import { todoCount as funeralTodos } from './funerals';
import { todoCount as pawnTodos } from './pawn';
import { todoCount as drivingTodos } from './driving-school';
import { todoCount as marinaTodos } from './marina';
import { todoCount as pharmacyTodos } from './pharmacy';
import { todoCount as interpretTodos } from './interpreting';
import { todoCount as auctionTodos } from './auction-house';
import { todoCount as gymTodos } from './gym';
import { todoCount as campingTodos } from './camping';
import { todoCount as vetTodos } from './veterinary';
import { todoCount as cinemaTodos } from './cinema';
import { todoCount as parkingOpTodos } from './parking-operator';
import { todoCount as opticTodos } from './optician';
import { todoCount as bookTodos } from './bookstore';
import { todoCount as laundryTodos } from './laundry';
import { todoCount as groceryTodos } from './grocery';
import { todoCount as boardingTodos } from './pet-boarding';
import { todoCount as dentalTodos } from './dental';
import { todoCount as workshopTodos } from './car-workshop';
import { todoCount as floristTodos } from './florist';
import { todoCount as bakeryTodos } from './bakery';
import { todoCount as cleaningTodos } from './cleaning';
import { todoCount as photoTodos } from './photographer';
import { todoCount as golfTodos } from './golf';
import { todoCount as haulTodos } from './haulage';
import { todoCount as realtorTodos } from './realtor';
import { todoCount as printTodos } from './print-shop';
import { todoCount as brewTodos } from './brewery';
import { todoCount as instTodos } from './installation';
import { todoCount as rideTodos } from './riding';
import { todoCount as archTodos } from './architect';
import { todoCount as caterTodos } from './catering';
import { todoCount as mvTodos } from './moving';
import { todoCount as gdTodos } from './garden';
import { todoCount as buTodos } from './bus';
import { todoCount as gsTodos } from './game-studio';
import { todoCount as ttTodos } from './tattoo';
import { todoCount as cfTodos } from './conference';
import { todoCount as skTodos } from './ski';
import { todoCount as fnTodos } from './amusement';
import { todoCount as mdTodos } from './media';
import { todoCount as rcTodos } from './recycling';
import { todoCount as cbTodos } from './cabin';
import { todoCount as rpTodos } from './repair';
import { todoCount as beeTodos } from './apiary';
import { todoCount as cwTodos } from './coworking';
import { todoCount as chTodos } from './chimney';
import { todoCount as lsTodos } from './locksmith';
import { todoCount as glTodos } from './glazier';
import { todoCount as asTodos } from './arts-school';
import { todoCount as fiTodos } from './fishing';
import { todoCount as swTodos } from './sawmill';
import { todoCount as crTodos } from './coffee';
import { todoCount as gcTodos } from './grave-care';
import { todoCount as fdTodos } from './dairy';
import { todoCount as sgTodos } from './security-guard';
import { todoCount as twTodos } from './towing';
import { todoCount as thTodos } from './tyre-hotel';
import { todoCount as rnTodos } from './car-rental';
import { todoCount as dlTodos } from './dental-lab';
import { todoCount as syTodos } from './scrapyard';
import { todoCount as jwTodos } from './jeweller';
import { todoCount as wnTodos } from './winery';
import { todoCount as npTodos } from './nursery';
import { todoCount as tlTodos } from './tailor';
import { todoCount as bwTodos } from './bowling';
import { todoCount as slTodos } from './salon';
import { todoCount as evTodos } from './charging';
import { todoCount as dyTodos } from './distillery';
import { todoCount as mgTodos } from './massage';
import { todoCount as fkTodos } from './foodtruck';
import { todoCount as fsTodos } from './fuel';
import { todoCount as muTodos } from './music';
import { todoCount as fpTodos } from './film';
import { todoCount as exTodos } from './experience';
import { todoCount as knTodos } from './kennel';
import { todoCount as snTodos } from './joinery';
import { todoCount as rsTodos } from './studio';
import { todoCount as otTodos } from './translation';
import { todoCount as pdTodos } from './padel';
import { todoCount as cyTodos } from './bike';

export interface HeavyCounts { rv: { overdue: number; goals: number }; cl: number; rh: { needsPlan: number; due: number }; wt: number; tr: number; ky: number; kt: string[]; sr: number; fx: number; pe?: number; es?: number; gt?: number; ps?: number; dac?: number | null; pw?: number; at?: number; ft?: number; vg?: number; idd?: number; lo?: number; tv?: number; tx?: number; sj?: number; hs?: number; ip?: number; st?: number; cf?: number; sb?: number; ll?: number; ct?: number; cd?: number; hc?: number; ar?: number; sc?: number; hm?: number; fu?: number; pn?: number; ds?: number; mr?: number; ph?: number; tk?: number; au?: number; gy?: number; cp?: number; vt?: number; ci?: number; po?: number; os?: number; bs?: number; ld?: number; gr?: number; pb?: number; dt?: number; ws?: number; fl?: number; bk?: number; cl2?: number; ph2?: number; gf?: number; hl?: number; rm?: number; pr?: number; br?: number; ins?: number; rd?: number; ak?: number; cat?: number; mv?: number; gd?: number; bu?: number; gs?: number; tt?: number; cfr?: number; sk?: number; fn?: number; md?: number; rc?: number; cb?: number; rp?: number; bee?: number; cw?: number; ch?: number; lsm?: number; gl?: number; asc?: number; fi?: number; sw?: number; cr?: number; gc?: number; fd?: number; sg?: number; tw?: number; th?: number; rn?: number; dl?: number; sy?: number; jw?: number; wn?: number; np?: number; tl?: number; bw?: number; sl?: number; ev?: number; dy?: number; mg?: number; fk?: number; fs?: number; mu?: number; fp?: number; ex?: number; kn?: number; sn?: number; rs?: number; ot?: number; pd?: number; cy?: number }
const CACHE_MINUTES = 15;

async function computeHeavy(companyId: number): Promise<HeavyCounts> {
  const [rv, cl, rh, wt, tr, ky, kt, sr, fx, pe, es, gt, ps, dac, pw, at, ft, vg, idd, lo, tv, tx, sj, hs, ip, st, cf, sb, ll, ct, cd, hc, ar, sc, hm, fu, pn, ds, mr, ph, tk, au, gy, cp, vt, ci, po, os, bs, ld, gr, pb, dt, ws, fl, bk, cl2, ph2, gf, hl, rm, pr, br, ins, rd, ak, cat, mv, gd, bu, gs, tt, cfr, sk, fn, md, rc, cb, rp, bee, cw, ch, lsm, gl, asc, fi, sw, cr, gc, fd, sg, tw, th, rn, dl, sy, jw, wn, np, tl, bw, sl, ev, dy, mg, fk, fs, mu, fp, ex, kn, sn, rs, ot, pd, cy] = await Promise.all([
    reviewTodos(companyId).catch(() => ({ overdue: 0, goals: 0 })),
    checklistTodos(companyId).catch(() => 0),
    rehabTodos(companyId).catch(() => ({ needsPlan: 0, due: 0 })),
    workingTime(companyId).then((o) => o.flagged).catch(() => 0),
    timeReports(companyId).then((o) => o.missing).catch(() => 0),
    keyItems(companyId).then((o) => o.rows.filter((r) => r.flags.some((f) => f.startsWith('Ska lämnas'))).length).catch(() => 0),
    sql`SELECT 1 FROM kpi_targets WHERE company_id = ${companyId} LIMIT 1`.then(async (r) => (r.length ? (await kpiTargets(companyId)).reds : [])).catch(() => [] as string[]),
    safetyTodos(companyId).catch(() => 0),
    sql<{ n: number }[]>`SELECT count(*)::int AS n FROM fx_alert_events WHERE company_id = ${companyId} AND cleared_at IS NULL`.then((r) => r[0].n).catch(() => 0),
    payEquityTodos(companyId).catch(() => 0),
    supportTodos(companyId).catch(() => 0),
    greenLate(companyId).catch(() => 0),
    profitShareUnpaid(companyId).catch(() => 0),
    dac7Pending(companyId).catch(() => null),
    postedTodos(companyId).catch(() => 0),
    artistTodos(companyId).catch(() => 0),
    foreignReclaims(companyId).catch(() => 0),
    vatGroupTodos(companyId).catch(() => 0),
    investorTodos(companyId).catch(() => 0),
    lotteryTodos(companyId).catch(() => 0),
    travelTodos(companyId).catch(() => 0),
    taxiTodos(companyId).catch(() => 0),
    seaTodos(companyId).catch(() => 0),
    chairTodos(companyId).catch(() => 0),
    athleteTodos(companyId).catch(() => 0),
    scholarshipTodos(companyId).catch(() => 0),
    crowdTodos(companyId).catch(() => 0),
    staffingTodos(companyId).catch(() => 0),
    leaseTodos(companyId).catch(() => 0),
    contestTodos(companyId).catch(() => 0),
    carTodos(companyId).catch(() => 0),
    careTodos(companyId).catch(() => 0),
    artTodos(companyId).catch(() => 0),
    schoolTodos(companyId).catch(() => 0),
    homeCareTodos(companyId).catch(() => 0),
    funeralTodos(companyId).catch(() => 0),
    pawnTodos(companyId).catch(() => 0),
    drivingTodos(companyId).catch(() => 0),
    marinaTodos(companyId).catch(() => 0),
    pharmacyTodos(companyId).catch(() => 0),
    interpretTodos(companyId).catch(() => 0),
    auctionTodos(companyId).catch(() => 0),
    gymTodos(companyId).catch(() => 0),
    campingTodos(companyId).catch(() => 0),
    vetTodos(companyId).catch(() => 0),
    cinemaTodos(companyId).catch(() => 0),
    parkingOpTodos(companyId).catch(() => 0),
    opticTodos(companyId).catch(() => 0),
    bookTodos(companyId).catch(() => 0),
    laundryTodos(companyId).catch(() => 0),
    groceryTodos(companyId).catch(() => 0),
    boardingTodos(companyId).catch(() => 0),
    dentalTodos(companyId).catch(() => 0),
    workshopTodos(companyId).catch(() => 0),
    floristTodos(companyId).catch(() => 0),
    bakeryTodos(companyId).catch(() => 0),
    cleaningTodos(companyId).catch(() => 0),
    photoTodos(companyId).catch(() => 0),
    golfTodos(companyId).catch(() => 0),
    haulTodos(companyId).catch(() => 0),
    realtorTodos(companyId).catch(() => 0),
    printTodos(companyId).catch(() => 0),
    brewTodos(companyId).catch(() => 0),
    instTodos(companyId).catch(() => 0),
    rideTodos(companyId).catch(() => 0),
    archTodos(companyId).catch(() => 0),
    caterTodos(companyId).catch(() => 0), mvTodos(companyId).catch(() => 0), gdTodos(companyId).catch(() => 0), buTodos(companyId).catch(() => 0), gsTodos(companyId).catch(() => 0), ttTodos(companyId).catch(() => 0), cfTodos(companyId).catch(() => 0), skTodos(companyId).catch(() => 0), fnTodos(companyId).catch(() => 0), mdTodos(companyId).catch(() => 0), rcTodos(companyId).catch(() => 0),
    cbTodos(companyId).catch(() => 0), rpTodos(companyId).catch(() => 0), beeTodos(companyId).catch(() => 0), cwTodos(companyId).catch(() => 0), chTodos(companyId).catch(() => 0),
    lsTodos(companyId).catch(() => 0), glTodos(companyId).catch(() => 0), asTodos(companyId).catch(() => 0), fiTodos(companyId).catch(() => 0), swTodos(companyId).catch(() => 0),
    crTodos(companyId).catch(() => 0), gcTodos(companyId).catch(() => 0), fdTodos(companyId).catch(() => 0), sgTodos(companyId).catch(() => 0), twTodos(companyId).catch(() => 0),
    thTodos(companyId).catch(() => 0), rnTodos(companyId).catch(() => 0), dlTodos(companyId).catch(() => 0), syTodos(companyId).catch(() => 0),
    jwTodos(companyId).catch(() => 0), wnTodos(companyId).catch(() => 0), npTodos(companyId).catch(() => 0), tlTodos(companyId).catch(() => 0), bwTodos(companyId).catch(() => 0),
    slTodos(companyId).catch(() => 0), evTodos(companyId).catch(() => 0), dyTodos(companyId).catch(() => 0), mgTodos(companyId).catch(() => 0), fkTodos(companyId).catch(() => 0),
    fsTodos(companyId).catch(() => 0), muTodos(companyId).catch(() => 0), fpTodos(companyId).catch(() => 0), exTodos(companyId).catch(() => 0), knTodos(companyId).catch(() => 0),
    snTodos(companyId).catch(() => 0), rsTodos(companyId).catch(() => 0), otTodos(companyId).catch(() => 0), pdTodos(companyId).catch(() => 0), cyTodos(companyId).catch(() => 0),
  ]);
  return { rv, cl, rh, wt, tr, ky, kt, sr, fx, pe, es, gt, ps, dac, pw, at, ft, vg, idd, lo, tv, tx, sj, hs, ip, st, cf, sb, ll, ct, cd, hc, ar, sc, hm, fu, pn, ds, mr, ph, tk, au, gy, cp, vt, ci, po, os, bs, ld, gr, pb, dt, ws, fl, bk, cl2, ph2, gf, hl, rm, pr, br, ins, rd, ak, cat, mv, gd, bu, gs, tt, cfr, sk, fn, md, rc, cb, rp, bee, cw, ch, lsm, gl, asc, fi, sw, cr, gc, fd, sg, tw, th, rn, dl, sy, jw, wn, np, tl, bw, sl, ev, dy, mg, fk, fs, mu, fp, ex, kn, sn, rs, ot, pd, cy };
}

/** Cachade tunga räkningar för att göra-listan */
export async function heavyCounts(companyId: number): Promise<HeavyCounts> {
  const [c] = await sql<{ data: HeavyCounts }[]>`SELECT data FROM todo_cache WHERE company_id = ${companyId} AND computed_at > now() - make_interval(mins => ${CACHE_MINUTES})`;
  if (c) return c.data;
  const data = await computeHeavy(companyId);
  await sql`INSERT INTO todo_cache (company_id, data, computed_at) VALUES (${companyId}, ${sql.json(data as never)}, now())
    ON CONFLICT (company_id) DO UPDATE SET data = EXCLUDED.data, computed_at = EXCLUDED.computed_at`;
  return data;
}

/** Nollställer cachen när något sparas i bolaget */
export async function invalidateTodos(companyId: number) { await sql`DELETE FROM todo_cache WHERE company_id = ${companyId}`; }

export interface Todo { key: string; title: string; count: number; href: string; level: 'danger' | 'warn' | 'info' }

/** Allt som väntar på någon i bolaget – visas på översikten och som siffra i menyn */
export async function companyTodos(companyId: number, opts: { modules: string[]; owner: boolean; userId: number; ledger?: boolean; payroll?: boolean }): Promise<Todo[]> {
  const t = today();
  const b = `/c/${companyId}`;
  const has = (m: string) => opts.modules.includes(m);
  const [c] = await sql<Record<string, number | boolean>[]>`
    SELECT
      (SELECT count(*)::int FROM supplier_invoices WHERE company_id = ${companyId} AND status = 'booked') AS attest,
      (SELECT count(*)::int FROM nps_surveys WHERE company_id = ${companyId} AND score <= 6 AND answered_at IS NOT NULL AND followed_up_at IS NULL) AS nps_detractors,
      (SELECT count(*)::int FROM voucher_template_runs WHERE company_id = ${companyId} AND status = 'pending') AS template_runs,
      (SELECT count(*)::int FROM continuity_plans p WHERE p.company_id = ${companyId} AND p.reviewed_on IS NOT NULL AND p.reviewed_on < ${addDays(t, -365)}::date) AS continuity,
      (SELECT count(*)::int FROM kpi_alert_events e JOIN kpi_alerts a ON a.id = e.alert_id WHERE e.company_id = ${companyId} AND e.cleared_at IS NULL AND a.active) AS kpi_alerts,
      (SELECT count(*)::int FROM invoices WHERE company_id = ${companyId} AND reduction_status = 'to_request') AS rotrut,
      (SELECT count(*)::int FROM client_questions WHERE company_id = ${companyId} AND status = 'open' AND asked_by IS DISTINCT FROM ${opts.userId} AND NOT needs_document) AS questions,
      (SELECT count(*)::int FROM client_questions WHERE company_id = ${companyId} AND status = 'open' AND asked_by IS DISTINCT FROM ${opts.userId} AND needs_document) AS documents,
      (SELECT count(*)::int FROM comment_mentions m JOIN comments cm ON cm.id = m.comment_id WHERE m.user_id = ${opts.userId} AND m.seen_at IS NULL AND cm.company_id = ${companyId}) AS mentions,
      (SELECT count(*)::int FROM client_questions WHERE company_id = ${companyId} AND status = 'answered' AND asked_by = ${opts.userId}) AS answers,
      (SELECT count(*)::int FROM invoice_checkouts WHERE company_id = ${companyId} AND status = 'mismatch') AS card_issues,
      (SELECT count(*)::int FROM inbox_documents WHERE company_id = ${companyId} AND status IN ('ready','failed')) AS inbox,
      (SELECT count(*)::int FROM supplier_invoices WHERE company_id = ${companyId} AND status = 'approved' AND due_date <= ${addDays(t, 7)}) AS pay,
      (SELECT count(*)::int FROM invoices WHERE company_id = ${companyId} AND status = 'booked' AND due_date < ${t}) AS overdue,
      (SELECT count(*)::int FROM invoices WHERE company_id = ${companyId} AND status = 'draft') AS drafts,
      (SELECT count(*)::int FROM bank_transactions WHERE company_id = ${companyId} AND status = 'unmatched') AS bank,
      (SELECT count(*)::int FROM tax_deferrals WHERE company_id = ${companyId} AND ended_at IS NULL AND end_date < ${t}) AS deferral_expired,
      (SELECT count(*)::int FROM tax_deferrals WHERE company_id = ${companyId} AND ended_at IS NULL AND end_date BETWEEN ${t} AND ${addDays(t, 14)}) AS deferral_soon,
      (SELECT count(*)::int FROM absences WHERE company_id = ${companyId} AND status = 'requested') AS absence,
      (SELECT count(*)::int FROM exp_claims WHERE company_id = ${companyId} AND status = 'submitted') AS claims,
      (SELECT count(*)::int FROM res_bookings WHERE company_id = ${companyId} AND status = 'pending' AND ends_at > now()) AS bookings,
      (SELECT dpa_accepted_at IS NULL FROM companies WHERE id = ${companyId}) AS no_dpa,
      (SELECT errors FROM integrity_runs WHERE company_id = ${companyId} ORDER BY run_at DESC LIMIT 1) AS integrity,
      (SELECT totp_enabled_at IS NULL FROM users WHERE id = ${opts.userId})
        AND NOT EXISTS (SELECT 1 FROM passkeys WHERE user_id = ${opts.userId}) AS no_mfa`;
  const late = (await likelyLate(companyId).catch(() => [])).length;
  const cov = opts.ledger === false ? { breach: 0, warning: 0 } : await covenantAlerts(companyId).catch(() => ({ breach: 0, warning: 0 }));
  // De tyngre räkningarna cachas per bolag (högst 15 minuter gamla, nollställs när något sparas) – behörigheten tillämpas här, inte i cachen
  const h = await heavyCounts(companyId);
  const rv = opts.payroll === false ? { overdue: 0, goals: 0 } : h.rv;
  const cl = opts.payroll === false ? 0 : h.cl;
  const rh = opts.payroll === false ? { needsPlan: 0, due: 0 } : h.rh;
  const wt = opts.payroll === false ? 0 : h.wt;
  const tr = opts.payroll === false ? 0 : h.tr;
  const ky = opts.payroll === false ? 0 : h.ky;
  const kt = opts.ledger === false ? [] : h.kt;
  const sr = opts.payroll === false ? 0 : h.sr;
  const fx = opts.ledger === false ? 0 : h.fx;
  const pe = opts.payroll === false ? 0 : (h.pe ?? 0);
  const es = opts.payroll === false ? 0 : (h.es ?? 0);
  const gt = opts.ledger === false ? 0 : (h.gt ?? 0);
  const ps = opts.payroll === false || opts.ledger === false ? 0 : (h.ps ?? 0);
  const dac = opts.ledger === false ? null : (h.dac ?? null);
  const pw = opts.payroll === false ? 0 : (h.pw ?? 0);
  const at = opts.payroll === false ? 0 : (h.at ?? 0);
  const ft = opts.ledger === false ? 0 : (h.ft ?? 0);
  const L = (v?: number) => (opts.ledger === false ? 0 : (v ?? 0));
  const vg = L(h.vg), idd = L(h.idd), lo = L(h.lo), tv = L(h.tv), tx = L(h.tx);
  const sj = opts.payroll === false ? 0 : (h.sj ?? 0);
  const ip = opts.payroll === false ? 0 : L(h.ip);
  const hs = L(h.hs), st = L(h.st), cf = L(h.cf), sb = L(h.sb), ll = L(h.ll), ct = L(h.ct), cd = L(h.cd), hc = L(h.hc), ar = L(h.ar), sc = L(h.sc), hm = L(h.hm), fu = L(h.fu), pn = L(h.pn), ds = L(h.ds), mr = L(h.mr), ph = L(h.ph), tk = L(h.tk), au = L(h.au), gy = L(h.gy), cp = L(h.cp), vt = L(h.vt), ci = L(h.ci), po = L(h.po), os = L(h.os), bs = L(h.bs), ld = L(h.ld), gr = L(h.gr), pb = L(h.pb), dt = L(h.dt), ws = L(h.ws), fl = L(h.fl), bk = L(h.bk), cl2 = L(h.cl2), ph2 = L(h.ph2), gf = L(h.gf), hl = L(h.hl), rm = L(h.rm), pr = L(h.pr), br = L(h.br), ins = L(h.ins), rd = L(h.rd), ak = L(h.ak), cat = L(h.cat), mv = L(h.mv), gd = L(h.gd), bu = L(h.bu), gs = L(h.gs), tt = L(h.tt), cfr = L(h.cfr), sk = L(h.sk), fn = L(h.fn), md = L(h.md), rc = L(h.rc), cb = L(h.cb), rp = L(h.rp), bee = L(h.bee), cw = L(h.cw), ch = L(h.ch), lsm = L(h.lsm), gl = L(h.gl), asc = L(h.asc), fi = L(h.fi), sw = L(h.sw), cr = L(h.cr), gc = L(h.gc), fd = L(h.fd), sg = L(h.sg), tw = L(h.tw), th = L(h.th), rn = L(h.rn), dl = L(h.dl), sy = L(h.sy), jw = L(h.jw), wn = L(h.wn), np = L(h.np), tl = L(h.tl), bw = L(h.bw), sl = L(h.sl), ev = L(h.ev), dy = L(h.dy), mg = L(h.mg), fk = L(h.fk), fs = L(h.fs), mu = L(h.mu), fp = L(h.fp), ex = L(h.ex), kn = L(h.kn), sn = L(h.sn), rs = L(h.rs), ot = L(h.ot), pd = L(h.pd), cy = L(h.cy);
  const deadlines = (await companyDeadlines(companyId)).filter((d) => d.status === 'overdue' || d.status === 'soon');
  const n = (k: string) => Number(c[k] ?? 0);
  const list: (Todo | false)[] = [
    n('integrity') > 0 && { key: 'integrity', title: 'Integritetskontrollen hittade avvikelser i bokföringen', count: n('integrity'), href: `${b}/installningar/integritet`, level: 'danger' },
    deadlines.some((d) => d.status === 'overdue') && { key: 'deadline', title: 'Försenade deadlines', count: deadlines.filter((d) => d.status === 'overdue').length, href: `${b}/deadlines`, level: 'danger' },
    opts.owner && n('continuity') > 0 && { key: 'continuity', title: 'Kontinuitetsplanen behöver gås igenom (mer än ett år sedan)', count: 1, href: `${b}/kontinuitetsplan`, level: 'warn' },
    rv.overdue > 0 && { key: 'reviews', title: 'Medarbetarsamtal som är förfallna', count: rv.overdue, href: `${b}/lon/samtal`, level: 'warn' },
    rv.goals > 0 && { key: 'review_goals', title: 'Mål från medarbetarsamtal att följa upp', count: rv.goals, href: `${b}/lon/samtal`, level: 'info' },
    cl > 0 && { key: 'employee_checklists', title: 'Checklistor för nya eller avslutade anställningar med öppna punkter', count: cl, href: `${b}/lon/checklistor`, level: 'warn' },
    rh.needsPlan > 0 && { key: 'rehab', title: 'Sjukfrånvaro som behöver en rehabiliteringsplan', count: rh.needsPlan, href: `${b}/lon/rehabilitering`, level: 'warn' },
    rh.due > 0 && { key: 'rehab_actions', title: 'Rehabiliteringsåtgärder att följa upp', count: rh.due, href: `${b}/lon/rehabilitering`, level: 'warn' },
    wt > 0 && { key: 'working_time', title: 'Arbetstid att se över (vila eller övertid enligt arbetstidslagen)', count: wt, href: `${b}/lon/arbetstid`, level: 'warn' },
    tr > 0 && { key: 'time_reports', title: 'Anställda som saknar tidrapport för förra veckan', count: tr, href: `${b}/lon/tidrapporter`, level: 'info' },
    ky > 0 && { key: 'keys', title: 'Nycklar och passerkort hos anställda som slutat', count: ky, href: `${b}/nycklar`, level: 'warn' },
    sr > 0 && { key: 'safety_rounds', title: 'Skyddsronder eller arbetsmiljöåtgärder som är försenade', count: sr, href: `${b}/arbetsmiljo/skyddsronder`, level: 'warn' },
    pe > 0 && { key: 'pay_equity', title: `Årets lönekartläggning är inte klar`, count: pe, href: `${b}/lon/lonekartlaggning`, level: 'info' },
    es > 0 && { key: 'employment_support', title: 'Anställningsstöd att rekvirera eller beslut som snart löper ut', count: es, href: `${b}/lon/anstallningsstod`, level: 'warn' },
    gt > 0 && { key: 'green_tech', title: 'Grön teknik: begär utbetalning från Skatteverket senast 31 januari', count: gt, href: `${b}/fakturor/gron-teknik`, level: 'warn' },
    ps > 0 && { key: 'profit_share', title: 'Avsättning till vinstandelsstiftelsen som inte är inbetald', count: ps, href: `${b}/lon/vinstandelsstiftelse`, level: 'info' },
    pw > 0 && { key: 'posted_a1', title: 'Utsända där intyg A1 saknas, har gått ut eller går ut före utsändningens slut', count: pw, href: `${b}/lon/utsanda`, level: 'warn' },
    at > 0 && { key: 'artist_tax', title: 'A-SINK att redovisa i arbetsgivardeklarationen', count: at, href: `${b}/a-sink`, level: 'warn' },
    ft > 0 && { key: 'foreign_tax_reclaim', title: 'Utländsk källskatt över skatteavtalets nivå att återkräva', count: ft, href: `${b}/skatt/utlandsk-skatt`, level: 'info' },
    vg > 0 && { key: 'vat_group', title: 'Momsgruppen: ändringar att anmäla eller fakturor med moms inom gruppen', count: vg, href: `${b}/moms/grupp`, level: 'warn' },
    idd > 0 && { key: 'investor_ku28', title: 'Kontrolluppgift för investeraravdrag (KU28) att lämna', count: idd, href: `${b}/aktiebok/investeraravdrag`, level: 'warn' },
    lo > 0 && { key: 'lottery_report', title: 'Lotterier att redovisa till kommunens kontrollant', count: lo, href: `${b}/forening/insamling`, level: 'info' },
    tv > 0 && { key: 'travel_vmb', title: 'Resor som har gått men inte bokförts med vinstmarginalbeskattning', count: tv, href: `${b}/vmb/resor`, level: 'warn' },
    tx > 0 && { key: 'taxi_passes', title: 'Taxibilar med saknade körpassnummer', count: tx, href: `${b}/taxi`, level: 'warn' },
    sj > 0 && { key: 'sea_support', title: 'Sjöfartsstöd som inte har sökts hos Trafikverket', count: sj, href: `${b}/lon/sjoinkomst`, level: 'warn' },
    hs > 0 && { key: 'chair_rental', title: 'Stolhyror som förfallit eller hyresgäster utan kontrollerad F-skatt', count: hs, href: `${b}/hyrstol`, level: 'warn' },
    ip > 0 && { key: 'athlete_fees', title: 'Idrottsutövare över halva prisbasbeloppet utan bokförda arbetsgivaravgifter', count: ip, href: `${b}/forening/idrott`, level: 'warn' },
    st > 0 && { key: 'scholarships', title: 'Skattepliktiga stipendier som inte redovisats i arbetsgivardeklarationen', count: st, href: `${b}/stipendier`, level: 'warn' },
    cf > 0 && { key: 'crowdfunding', title: 'Avslutade gräsrotskampanjer som inte avräknats', count: cf, href: `${b}/grasrotsfinansiering`, level: 'warn' },
    sb > 0 && { key: 'staffing', title: 'Rapporterade konsulttimmar från tidigare månader som inte fakturerats', count: sb, href: `${b}/bemanning`, level: 'warn' },
    ll > 0 && { key: 'land_lease', title: 'Arrenden med uppsägningstid som snart går ut eller förskott att periodisera', count: ll, href: `${b}/arrende`, level: 'warn' },
    ct > 0 && { key: 'contest_prizes', title: 'Tävlingspriser som ska redovisas i arbetsgivardeklarationen', count: ct, href: `${b}/tavlingar`, level: 'warn' },
    cd > 0 && { key: 'car_stock', title: 'Lagerbilar som stått mer än 90 dagar', count: cd, href: `${b}/bilhandel`, level: 'info' },
    hc > 0 && { key: 'care_vat', title: 'Jämkning av ingående moms för förra året är inte bokförd', count: hc, href: `${b}/vard`, level: 'warn' },
    ar > 0 && { key: 'resale_right', title: 'Följerätt för sålda konstverk som inte har redovisats', count: ar, href: `${b}/konsthandel`, level: 'warn' },
    sc > 0 && { key: 'school_grants', title: 'Skolenheter som saknar bokfört bidrag för förra månaden', count: sc, href: `${b}/skola`, level: 'warn' },
    hm > 0 && { key: 'home_care', title: 'Hemtjänstbrukare utan rapporterad tid för förra månaden', count: hm, href: `${b}/hemtjanst`, level: 'warn' },
    fu > 0 && { key: 'funerals', title: 'Begravningsuppdrag som varit öppna i mer än 60 dagar', count: fu, href: `${b}/begravning`, level: 'info' },
    pn > 0 && { key: 'pawn_loans', title: 'Förfallna pantlån eller auktionsöverskott som ska regleras', count: pn, href: `${b}/pantbank`, level: 'warn' },
    ds > 0 && { key: 'lesson_packages', title: 'Lektionspaket med lektioner kvar som inte använts på ett halvår', count: ds, href: `${b}/trafikskola`, level: 'info' },
    mr > 0 && { key: 'berths_unpaid', title: 'Båtplatser som är obetalda inför eller under säsongen', count: mr, href: `${b}/marina`, level: 'warn' },
    ph > 0 && { key: 'pharmacy_region', title: 'Regionens del för förra månaden är inte avräknad', count: ph, href: `${b}/apotek`, level: 'warn' },
    tk > 0 && { key: 'interpret_jobs', title: 'Utförda tolkuppdrag som inte fakturerats', count: tk, href: `${b}/tolk`, level: 'warn' },
    au > 0 && { key: 'auction_settlements', title: 'Sålda auktionsföremål där inlämnaren inte fått betalt inom 30 dagar', count: au, href: `${b}/auktionsfirma`, level: 'warn' },
    gy > 0 && { key: 'gym_expiring', title: 'Gymkort som går ut inom 30 dagar', count: gy, href: `${b}/gym`, level: 'info' },
    cp > 0 && { key: 'camping_unpaid', title: 'Campingbokningar med ankomst inom en vecka som inte är betalda', count: cp, href: `${b}/camping`, level: 'warn' },
    vt > 0 && { key: 'vet_insurer', title: 'Ersättningar från djurförsäkringsbolag som är obetalda efter 30 dagar', count: vt, href: `${b}/veterinar`, level: 'warn' },
    ci > 0 && { key: 'cinema_settlements', title: 'Avslutade biografveckor som inte avräknats mot distributören', count: ci, href: `${b}/biograf`, level: 'warn' },
    po > 0 && { key: 'parking_rent', title: 'Förra månadens markhyra för parkeringsområden är inte bokförd', count: po, href: `${b}/parkering`, level: 'warn' },
    os > 0 && { key: 'optic_subsidy', title: 'Glasögonbidrag som regionen inte betalat efter 30 dagar', count: os, href: `${b}/optiker`, level: 'warn' },
    bs > 0 && { key: 'book_reserve', title: 'Förra kvartalets returreserv är inte avstämd', count: bs, href: `${b}/bokhandel`, level: 'warn' },
    ld > 0 && { key: 'laundry_waiting', title: 'Tvättordrar som är klara men inte hämtade', count: ld, href: `${b}/tvatteri`, level: 'info' },
    gr > 0 && { key: 'grocery_settlements', title: 'Förra månadens pant- eller ombudsavräkning saknas', count: gr, href: `${b}/livsmedel`, level: 'warn' },
    dt > 0 && { key: 'dental_fk', title: 'Tandvårdsstöd som Försäkringskassan inte betalat efter 30 dagar', count: dt, href: `${b}/tandvard`, level: 'warn' },
    ws > 0 && { key: 'workshop_delivery', title: 'Färdiga bilar som inte lämnats ut och fakturerats', count: ws, href: `${b}/bilverkstad`, level: 'info' },
    fl > 0 && { key: 'florist_settlement', title: 'Förra månadens ordrar via blomsternätverket är inte avräknade', count: fl, href: `${b}/blomster`, level: 'warn' },
    bk > 0 && { key: 'bakery_wholesale', title: 'Grossistkunder med ofakturerade brödleveranser', count: bk, href: `${b}/bageri`, level: 'warn' },
    cl2 > 0 && { key: 'cleaning_visits', title: 'Utförda städbesök från tidigare månader som inte fakturerats', count: cl2, href: `${b}/stadning`, level: 'warn' },
    ph2 > 0 && { key: 'photo_licences', title: 'Bildlicensmånader som är slut men inte intäktsförda', count: ph2, href: `${b}/fotograf`, level: 'info' },
    gf > 0 && { key: 'golf_unpaid', title: 'Årsavgifter för golf som är obetalda efter 30 dagar', count: gf, href: `${b}/golf`, level: 'warn' },
    hl > 0 && { key: 'haulage_invoices', title: 'Åkerikunder med ofakturerade körningar från tidigare månader', count: hl, href: `${b}/akeri`, level: 'warn' },
    rm > 0 && { key: 'realtor_close', title: 'Tillträden som passerat utan provisionsfaktura', count: rm, href: `${b}/maklare`, level: 'warn' },
    br > 0 && { key: 'brewery_expired', title: 'Batcher med osålt öl efter bäst före-datum', count: br, href: `${b}/bryggeri`, level: 'warn' },
    ins > 0 && { key: 'installation_stale', title: 'Serviceordrar som stått stilla i 30 dagar', count: ins, href: `${b}/installation`, level: 'info' },
    rd > 0 && { key: 'riding_livery', title: 'Obetald inackordering eller hästar kvar efter avtalets slut', count: rd, href: `${b}/ridskola`, level: 'warn' },
    ak > 0 && { key: 'architect_budget', title: 'Arkitektfaser över timbudgeten', count: ak, href: `${b}/arkitekt`, level: 'info' },
    cat > 0 && { key: 'catering_deposit', title: 'Obetald handpenning inom en vecka före evenemanget', count: cat, href: `${b}/catering`, level: 'warn' },
    mv > 0 && { key: 'storage_overdue', title: 'Magasineringsfakturor förbi förfallodagen', count: mv, href: `${b}/flyttfirma`, level: 'warn' },
    gd > 0 && { key: 'snow_unpaid', title: 'Obetalda snöröjningsavtal inför eller under säsongen', count: gd, href: `${b}/tradgard`, level: 'warn' },
    bu > 0 && { key: 'bus_uninvoiced', title: 'Bussresor som inte fakturerats inom 14 dagar', count: bu, href: `${b}/buss`, level: 'info' },
    gs > 0 && { key: 'game_unreleased', title: 'Spel som inte släppts 24 månader efter första aktiveringen', count: gs, href: `${b}/spelstudio`, level: 'warn' },
    tt > 0 && { key: 'tattoo_deposit', title: 'Handpenningar äldre än 90 dagar utan session', count: tt, href: `${b}/tatuering`, level: 'info' },
    cfr > 0 && { key: 'conf_release', title: 'Konferensblock förbi släppdatumet utan slutligt antal', count: cfr, href: `${b}/konferens`, level: 'warn' },
    sk > 0 && { key: 'ski_season', title: 'Säsongskort med avslutade månader som inte intäktsförts', count: sk, href: `${b}/skidanlaggning`, level: 'info' },
    fn > 0 && { key: 'fun_cards', title: 'Årskort som ligger efter i intäktsföringen', count: fn, href: `${b}/noje`, level: 'info' },
    md > 0 && { key: 'media_unpublished', title: 'Sponsrade avsnitt som inte publicerats inom 30 dagar', count: md, href: `${b}/media`, level: 'warn' },
    rc > 0 && { key: 'scrap_identity', title: 'Skrotinköp från privatpersoner utan registrerad identitet', count: rc, href: `${b}/atervinning`, level: 'warn' },
    cb > 0 && { key: 'cabin_deposit', title: 'Stugdepositioner som inte är reglerade två veckor efter avresan', count: cb, href: `${b}/stuguthyrning`, level: 'warn' },
    rp > 0 && { key: 'repair_uncollected', title: 'Reparationer som inte har hämtats inom 30 dagar', count: rp, href: `${b}/reparation`, level: 'info' },
    bee > 0 && { key: 'bee_treatment', title: 'Bisamhällen utan varroabehandling det senaste året', count: bee, href: `${b}/biodling`, level: 'info' },
    cw > 0 && { key: 'cw_invoice', title: 'Coworkingmedlemmar som inte är fakturerade för förra månaden', count: cw, href: `${b}/coworking`, level: 'warn' },
    ch > 0 && { key: 'chimney_overdue', title: 'Objekt med försenad brandskyddskontroll', count: ch, href: `${b}/sotning`, level: 'warn' },
    lsm > 0 && { key: 'locksmith_invoice', title: 'Låssmedsarbeten som inte är fakturerade inom en vecka', count: lsm, href: `${b}/lassmed`, level: 'warn' },
    gl > 0 && { key: 'glazier_insurer', title: 'Fordringar på försäkringsbolag obetalda efter 30 dagar', count: gl, href: `${b}/glasmasteri`, level: 'warn' },
    asc > 0 && { key: 'arts_unpaid', title: 'Obetalda terminsavgifter när terminen har börjat', count: asc, href: `${b}/kulturskola`, level: 'warn' },
    fi > 0 && { key: 'fish_note', title: 'Landningar utan avräkningsnota efter en vecka', count: fi, href: `${b}/fiske`, level: 'warn' },
    sw > 0 && { key: 'sawmill_measure', title: 'Timmerleveranser som inte är inmätta inom två veckor', count: sw, href: `${b}/sagverk`, level: 'warn' },
    cr > 0 && { key: 'coffee_cover', title: 'Råkaffelagret räcker mindre än två veckor', count: cr, href: `${b}/kafferosteri`, level: 'warn' },
    gc > 0 && { key: 'grave_renew', title: 'Gravskötselavtal som löper ut inom 60 dagar', count: gc, href: `${b}/gravskotsel`, level: 'info' },
    fd > 0 && { key: 'dairy_ripe', title: 'Färdiglagrade ostbatcher som väntar på kvalitetskontroll', count: fd, href: `${b}/gardsmejeri`, level: 'warn' },
    sg > 0 && { key: 'security_auth', title: 'Väktare vars godkännande går ut inom 30 dagar eller har gått ut', count: sg, href: `${b}/bevakning`, level: 'warn' },
    tw > 0 && { key: 'towing_storage', title: 'Fordon som stått uppställda mer än 30 dygn', count: tw, href: `${b}/bargning`, level: 'warn' },
    th > 0 && { key: 'tyre_change', title: 'Förvarade däcksatser utan bokat hjulskifte under skiftesperioden', count: th, href: `${b}/dackhotell`, level: 'warn' },
    rn > 0 && { key: 'rental_overdue', title: 'Hyrbilar som inte återlämnats efter avtalat datum', count: rn, href: `${b}/biluthyrning`, level: 'warn' },
    dl > 0 && { key: 'dental_lab_late', title: 'Tandtekniska beställningar som inte levererats till utlovat datum', count: dl, href: `${b}/tandtekniker`, level: 'warn' },
    sy > 0 && { key: 'scrapyard_report', title: 'Fordon som inte anmälts som skrotade inom 30 dagar', count: sy, href: `${b}/bilskrot`, level: 'warn' },
    jw > 0 && { key: 'jeweller_uncollected', title: 'Klara reparationer som inte hämtats på 60 dagar', count: jw, href: `${b}/guldsmed`, level: 'info' },
    wn > 0 && { key: 'winery_tax', title: 'Månader med vinförsäljning utan deklarerad alkoholskatt', count: wn, href: `${b}/vingard`, level: 'warn' },
    np > 0 && { key: 'nursery_late', title: 'Förbeställningar av plantor som inte levererats i tid', count: np, href: `${b}/plantskola`, level: 'warn' },
    tl > 0 && { key: 'tailor_uncollected', title: 'Plagg som inte hämtats – underrätta kunden eller sälj', count: tl, href: `${b}/skradderi`, level: 'info' },
    bw > 0 && { key: 'bowling_league', title: 'Seriespel att intäktsföra för förra månaden', count: bw, href: `${b}/bowling`, level: 'info' },
    sl > 0 && { key: 'salon_chair', title: 'Stolhyra att fakturera eller F-skatt att kontrollera', count: sl, href: `${b}/frisor`, level: 'warn' },
    ev > 0 && { key: 'charging_subscription', title: 'Laddabonnemang att intäktsföra för förra månaden', count: ev, href: `${b}/laddning`, level: 'info' },
    dy > 0 && { key: 'distillery_tax', title: 'Månader med alkoholskatt att bokföra', count: dy, href: `${b}/destilleri`, level: 'warn' },
    mg > 0 && { key: 'massage_card_expired', title: 'Utgångna klippkort att intäktsföra', count: mg, href: `${b}/massage`, level: 'info' },
    fk > 0 && { key: 'foodtruck_fee', title: 'Arrangörsavgifter att avräkna', count: fk, href: `${b}/foodtruck`, level: 'info' },
    fs > 0 && { key: 'fuel_settlement', title: 'Månader med drivmedel att avräkna med oljebolaget', count: fs, href: `${b}/bensinstation`, level: 'warn' },
    mu > 0 && { key: 'music_unpaid', title: 'Gage som inte betalats på 30 dagar', count: mu, href: `${b}/artist`, level: 'warn' },
    fp > 0 && { key: 'film_late', title: 'Filmproduktioner försenade mot planerad leverans', count: fp, href: `${b}/filmproduktion`, level: 'info' },
    ex > 0 && { key: 'experience_unplayed', title: 'Passerade bokningar att markera spelade eller avbokade', count: ex, href: `${b}/upplevelser`, level: 'info' },
    kn > 0 && { key: 'kennel_depreciation', title: 'Avelsdjur med avskrivning att bokföra', count: kn, href: `${b}/kennel`, level: 'info' },
    sn > 0 && { key: 'joinery_late', title: 'Snickeriorder som passerat leveransdatum', count: sn, href: `${b}/snickeri`, level: 'warn' },
    rs > 0 && { key: 'studio_unpublished', title: 'Betald sponsring för avsnitt som inte publicerats', count: rs, href: `${b}/studio`, level: 'info' },
    ot > 0 && { key: 'translation_late', title: 'Översättningsuppdrag att fakturera efter leveransdatum', count: ot, href: `${b}/oversattning`, level: 'warn' },
    pd > 0 && { key: 'padel_recognition', title: 'Medlemsavgifter att intäktsföra', count: pd, href: `${b}/padel`, level: 'info' },
    cy > 0 && { key: 'bike_late', title: 'Hyrcyklar som inte lämnats tillbaka i tid', count: cy, href: `${b}/cykel`, level: 'warn' },
    pr > 0 && { key: 'print_delivery', title: 'Tryckta jobb som inte levererats och fakturerats', count: pr, href: `${b}/tryckeri`, level: 'info' },
    pb > 0 && { key: 'boarding_vaccination', title: 'Bokade djur utan giltigt vaccinationsintyg', count: pb, href: `${b}/djurpension`, level: 'warn' },
    dac != null && { key: 'dac7', title: `Plattformsrapporteringen (DAC7) för ${dac} är inte lämnad – senast 31 januari`, count: 1, href: `${b}/plattformsrapportering?year=${dac}`, level: 'warn' },
    fx > 0 && { key: 'fx_alerts', title: 'Valutakursförlust över din gräns', count: fx, href: `${b}/valutaexponering/larm`, level: 'warn' },
    kt.length > 0 && { key: 'kpi_targets', title: `Nyckeltal rött två månader i rad: ${kt.join(', ')}`, count: kt.length, href: `${b}/nyckeltal/mal`, level: 'warn' },
    n('nps_detractors') > 0 && { key: 'nps_detractors', title: 'Missnöjda kunder att följa upp', count: n('nps_detractors'), href: `${b}/kunder/nps`, level: 'warn' },
    opts.ledger !== false && n('template_runs') > 0 && { key: 'template_runs', title: 'Återkommande verifikationer att bekräfta', count: n('template_runs'), href: `${b}/verifikationer/mallar`, level: 'warn' },
    cov.breach > 0 && { key: 'covenant_breach', title: 'Lånevillkor som inte är uppfyllda – kontakta banken', count: cov.breach, href: `${b}/finansiering/kovenanter`, level: 'danger' },
    cov.warning > 0 && { key: 'covenant_warning', title: 'Lånevillkor nära gränsen', count: cov.warning, href: `${b}/finansiering/kovenanter`, level: 'warn' },
    n('kpi_alerts') > 0 && { key: 'kpi_alerts', title: 'Nyckeltal utanför dina gränser', count: n('kpi_alerts'), href: `${b}/nyckeltal/larm`, level: 'warn' },
    n('overdue') > 0 && { key: 'overdue', title: 'Förfallna kundfakturor', count: n('overdue'), href: has('reskontra') ? `${b}/m/reskontra` : `${b}/fakturor`, level: 'danger' },
    n('deferral_expired') > 0 && { key: 'deferral_expired', title: 'Anstånd med skatt som har gått ut – betala in beloppet', count: n('deferral_expired'), href: `${b}/skattekonto/ranta`, level: 'danger' },
    n('deferral_soon') > 0 && { key: 'deferral_soon', title: 'Anstånd med skatt som går ut inom två veckor', count: n('deferral_soon'), href: `${b}/skattekonto/ranta`, level: 'warn' },
    n('pay') > 0 && { key: 'pay', title: 'Leverantörsfakturor att betala inom en vecka', count: n('pay'), href: `${b}/leverantorsfakturor/betalning`, level: 'warn' },
    n('documents') > 0 && { key: 'documents', title: 'Underlag att skicka in', count: n('documents'), href: `${b}/fragor`, level: 'warn' },
    n('mentions') > 0 && { key: 'mentions', title: 'Kommentarer där du nämns', count: n('mentions'), href: `${b}/kommentarer`, level: 'warn' },
    n('questions') > 0 && { key: 'questions', title: 'Frågor att svara på', count: n('questions'), href: `${b}/fragor`, level: 'warn' },
    n('answers') > 0 && { key: 'answers', title: 'Nya svar på dina frågor', count: n('answers'), href: `${b}/fragor`, level: 'info' },
    n('card_issues') > 0 && { key: 'card_issues', title: 'Kortbetalningar att kontrollera', count: n('card_issues'), href: `${b}/installningar/betalningar`, level: 'warn' },
    n('rotrut') > 0 && { key: 'rotrut', title: 'ROT/RUT att begära från Skatteverket', count: n('rotrut'), href: `${b}/fakturor/rotrut`, level: 'warn' },
    n('inbox') > 0 && { key: 'inbox', title: 'Fakturor i inkorgen att granska', count: n('inbox'), href: `${b}/leverantorsfakturor/inkorg`, level: 'warn' },
    n('attest') > 0 && { key: 'attest', title: 'Leverantörsfakturor att attestera', count: n('attest'), href: `${b}/leverantorsfakturor`, level: 'warn' },
    has('utlagg') && n('claims') > 0 && { key: 'claims', title: 'Utläggsräkningar att attestera', count: n('claims'), href: `${b}/m/utlagg`, level: 'warn' },
    n('absence') > 0 && { key: 'absence', title: 'Ledighetsansökningar', count: n('absence'), href: `${b}/lon/franvaro`, level: 'warn' },
    has('resurser') && n('bookings') > 0 && { key: 'bookings', title: 'Bokningar att godkänna', count: n('bookings'), href: `${b}/m/resurser`, level: 'warn' },
    n('bank') > 0 && { key: 'bank', title: 'Banktransaktioner att stämma av', count: n('bank'), href: `${b}/bank/avstamning`, level: 'info' },
    late > 0 && { key: 'likely_late', title: 'Fakturor som troligen blir sena (kunden brukar betala sent)', count: late, href: has('reskontra') ? `${b}/m/reskontra` : `${b}/fakturor?status=booked`, level: 'info' },
    n('drafts') > 0 && { key: 'drafts', title: 'Fakturautkast', count: n('drafts'), href: `${b}/fakturor`, level: 'info' },
    deadlines.some((d) => d.status === 'soon') && { key: 'soon', title: 'Deadlines inom två veckor', count: deadlines.filter((d) => d.status === 'soon').length, href: `${b}/deadlines`, level: 'info' },
    opts.owner && c.no_dpa === true && { key: 'dpa', title: 'Godkänn personuppgiftsbiträdesavtalet', count: 1, href: `${b}/installningar/gdpr`, level: 'info' },
    c.no_mfa === true && { key: 'mfa', title: 'Slå på tvåstegsverifiering för ditt konto', count: 1, href: '/konto', level: 'info' },
  ];
  return list.filter((x): x is Todo => !!x);
}

/** Antal saker som kräver handling (exkl. tips) – siffran i menyn */
export const urgentCount = (todos: Todo[]) => todos.filter((x) => x.level !== 'info').reduce((s, x) => s + x.count, 0);
