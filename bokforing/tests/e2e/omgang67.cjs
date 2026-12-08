// E2E omgång 56: personaluthyrning, arrende och jakträtt, tävlingar och priser, bilhandel, vård och tandvård
const { chromium } = require('playwright');
const http = require('node:http');
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const log = (...a) => console.log('✔', ...a);
const assert = (c, m) => { if (!c) throw new Error(m); };
const text = async (page) => { await page.waitForLoadState('networkidle').catch(() => {}); const sel = (await page.locator('main').count()) ? 'main' : 'body'; return (await page.locator(sel).first().innerText()).replace(/\s+/g, ' ').replace(/ /g, ' '); };
const iso = (d) => d.toISOString().slice(0, 10);
const day = (n) => iso(new Date(Date.now() - n * 864e5));
const YEAR = new Date().getFullYear();
const MONTH = new Date().getMonth() + 1;

async function invite(owner, B, email, role) {
  await owner.goto(B + '/installningar');
  await owner.fill('form:has(select[name=role]) input[name=email]', email);
  await owner.selectOption('form:has(select[name=role]) select[name=role]', role);
  await owner.click('button:has-text("Skapa inbjudan")');
  await owner.waitForURL(/invite=/);
  return (await owner.locator('code').textContent()).trim();
}
async function accept(browser, link, name, password) {
  const p = await (await browser.newContext()).newPage();
  p.setDefaultTimeout(20000);
  await p.goto(link);
  await p.fill('input[name=name]', name);
  await p.fill('input[name=password]', password);
  await p.click('button:has-text("Acceptera")');
  await p.waitForURL(BASE + '/');
  return p;
}
async function login(browser, email, password) {
  const p = await (await browser.newContext()).newPage();
  p.setDefaultTimeout(20000);
  await p.goto(BASE + '/login');
  await p.fill('input[name=email]', email);
  await p.fill('input[name=password]', password);
  await p.click('form button:has-text("Logga in")');
  await p.waitForURL(BASE + '/');
  return p;
}

const viesServer = http.createServer((req, res) => {
  const m = /\/ms\/([A-Z]{2})\/vat\/([0-9A-Z]+)/.exec(req.url || '');
  const ok = m && m[1] === 'DE' && m[2] === '123456789';
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ isValid: !!ok, name: ok ? 'EU KUND GMBH' : '---', address: ok ? 'Berlin' : '---', userError: ok ? 'VALID' : 'INVALID' }));
}).listen(3320);
const mailServer = http.createServer((req, res) => { req.resume(); req.on('end', () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"id":"m1"}'); }); }).listen(3303);

const luhn = (s) => { let sum = 0; for (let i = 0; i < s.length; i++) { let v = Number(s[s.length - 1 - i]); if (i % 2 === 1) { v *= 2; if (v > 9) v -= 9; } sum += v; } return sum % 10 === 0; };
const orgnrFor = (prefix) => { for (let i = 0; i < 10; i++) { const s = prefix + String(i); if (luhn(s)) return `${s.slice(0, 6)}-${s.slice(6)}`; } };

(async () => {
  const browser = await chromium.launch();
  const owner = await login(browser, 'agare@example.com', 'hemligtlosen1');
  let t;
  const nb = (s) => s.replace(/[\s  ]/g, '');

  const newCompany = async (name, prefix, type = 'AB') => {
    await owner.goto(BASE + '/');
    await owner.fill('input[name=name]', name);
    await owner.selectOption('select[name=company_type]', type);
    await owner.fill('input[name=orgnr]', type === 'EF' ? pnr('19801218', false, 52) : orgnrFor(String(prefix + (Date.now() % 900000)).slice(0, 9)));
    await owner.fill('input[name=fy_start]', `${YEAR}-01-01`); await owner.fill('input[name=fy_end]', `${YEAR}-12-31`);
    await owner.click('button:has-text("Skapa bolag")');
    await owner.waitForURL(/kom-igang/);
    const B0 = owner.url().replace(/\/kom-igang.*/, '');
    // EARLY_PREV_FY: tidigt på året hamnar day(n) i fjol – lägg då till fjolårets räkenskapsår
    if (new Date(Date.now() - 100 * 864e5).getFullYear() < YEAR) {
      await owner.goto(B0 + '/installningar');
      await owner.fill('form:has(button:has-text("Lägg till")) input[name=start]', `${YEAR - 1}-01-01`);
      await owner.fill('form:has(button:has-text("Lägg till")) input[name=end]', `${YEAR - 1}-12-31`);
      await owner.click('form:has(input[name=end]) button:has-text("Lägg till")');
      await owner.locator('text=Räkenskapsåret är tillagt').waitFor();
    }
    return B0;
  };
  const invoice = async (B, customer, amount, dateStr = day(1)) => {
    await owner.goto(B + '/fakturor/ny');
    await owner.selectOption('select[name=customer_id]', { label: customer });
    await owner.fill('input[name=invoice_date]', dateStr);
    const r0 = owner.locator('tbody tr').first();
    await r0.locator('td:nth-child(1) input').fill('Varor'); await r0.locator('td:nth-child(2) input').fill('1');
    await r0.locator('td:nth-child(3) input').fill('st'); await r0.locator('td:nth-child(4) input').fill(String(amount));
    await owner.click('button:has-text("Spara utkast")');
    await owner.waitForURL(/fakturor\/\d+\?ok/);
    await owner.click('button:has-text("Bokför faktura")');
    await owner.locator('text=Fakturan är bokförd').waitFor();
  };
  const voucher = async (B, desc, rows, d = day(1)) => {
    await owner.goto(B + '/verifikationer/ny');
    await owner.fill('input[name=date]', d);
    await owner.fill('input[name=description]', desc);
    for (let i = 0; i < rows.length; i++) {
      if (i >= 2) await owner.click('button:has-text("+ Rad")');
      const r = owner.locator('tbody tr').nth(i);
      await r.locator('td:nth-child(1) input').fill(String(rows[i][0]));
      if (rows[i][1] > 0) await r.locator('td:nth-child(3) input').fill(String(rows[i][1]));
      else await r.locator('td:nth-child(4) input').fill(String(-rows[i][1]));
    }
    await owner.click('button:has-text("Bokför")');
    await owner.waitForURL(/verifikationer\/\d+/).catch(async (e) => { throw new Error('verifikation: ' + (await text(owner)).slice(0, 600)); });
  };


  const num = (s) => Number(nb(s).replace(/[−–]/g, '-').replace(',', '.'));
  const addEmp = async (B, f, l, pn, extra = {}) => {
    await owner.goto(B + '/lon/anstallda');
    await owner.fill('input[name=first_name]', f); await owner.fill('input[name=last_name]', l);
    await owner.fill('input[name=personal_number]', pn); await owner.fill('input[name=monthly_salary]', '30000'); await owner.fill('input[name=tax_table]', '32');
    for (const [k, v] of Object.entries(extra)) await owner.fill(`form:has(input[name=first_name]) input[name=${k}]`, v);
    await owner.click('form:has(input[name=first_name]) button:has-text("Spara")'); await owner.waitForURL(/ok=/);
  };

  // Giltigt personnummer (ÅÅÅÅMMDD-NNNC) – kön styrs av näst sista siffran
  const pnr = (birth, female, serial = 12) => { const s = String(serial).padStart(2, '0') + (female ? '4' : '3'); const nine = birth.slice(2) + s; for (let c = 0; c < 10; c++) if (luhn(nine + c)) return `${birth}-${s}${c}`; };
  const post = async (loc) => { await Promise.all([owner.waitForResponse((r) => r.request().method() === 'POST'), loc.click()]); await owner.waitForLoadState('networkidle'); };
  const flash = async (s) => { await owner.locator(`text=${s}`).first().waitFor().catch(async () => { throw new Error(`väntade "${s}": ` + (await text(owner)).slice(0, 1200)); }); };
  const go = async (url) => { await owner.goto(url); await owner.waitForLoadState('networkidle'); };

  const B = await newCompany('Bank 67 AB', '560867000');
  const MM = String(new Date().getMonth() + 1).padStart(2, '0');
  const TODAY = day(0), MONTHSTR = TODAY.slice(0, 7);
  // Fjolårets räkenskapsår behövs för uppdrag som utfördes före årsskiftet
  if (new Date(Date.now() - 100 * 864e5).getFullYear() >= YEAR) {
    await owner.goto(B + '/installningar');
    await owner.fill('form:has(button:has-text("Lägg till")) input[name=start]', `${YEAR - 1}-01-01`);
    await owner.fill('form:has(button:has-text("Lägg till")) input[name=end]', `${YEAR - 1}-12-31`);
    await owner.click('form:has(input[name=end]) button:has-text("Lägg till")');
    await owner.locator('text=Räkenskapsåret är tillagt').waitFor();
  }


  const fill = async (form, vals) => { for (const [k, v] of Object.entries(vals)) await form.locator(`[name=${k}]`).fill(v); };
  const submit = async (form, label) => { await form.locator(`button:has-text("${label}")`).click(); await owner.waitForURL(/ok=|error=/); };
  const setHidden = async (loc, value) => { await loc.evaluate((e, v) => { e.value = v; }, value); };
  const prev = (() => { const [y, m] = TODAY.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; })();
  const val = async (sel) => nb(await owner.locator(sel).first().innerText());


  const put = async (form, vals) => { for (const [k, v] of Object.entries(vals)) { const l = form.locator(`[name=${k}]`).first(); if ((await l.evaluate((e) => e.tagName)) === 'SELECT') await l.selectOption(v); else await l.fill(v); } };
  const send = async (url, sel, vals, label, boxes = []) => { await go(url); const f = owner.locator(sel).first(); await put(f, vals); for (const b of boxes) await f.locator(`[name=${b}]`).check(); await submit(f, label); };
  const click = async (url, sel) => { await go(url); await owner.locator(sel).first().click(); await owner.waitForURL(/ok=|error=/); };
  const krs = (ore) => { const [i, d] = (ore / 100).toFixed(2).split('.'); return i.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ',' + d; };
  const months = (s, e) => { const out = []; let [y, m] = s.slice(0, 7).split('-').map(Number); while (`${y}-${String(m).padStart(2, '0')}` <= e.slice(0, 7)) { out.push(`${y}-${String(m).padStart(2, '0')}`); m++; if (m > 12) { m = 1; y++; } } return out; };

  // ================= Del 1: låssmed =================
  const LS = B + '/lassmed';
  const job = (vals) => send(LS, 'form.ls-new', { done_on: TODAY, surcharge: '0', ...vals }, 'Spara arbete');
  await job({ customer: 'Eva', kind: 'install', pnr: '8001011234', hours: '2', rate: '600' }); await flash('Ange personnumret med tolv siffror');
  await job({ customer: 'Eva', kind: 'install', pnr: '19800101-1234', hours: '2', rate: '600', surcharge: '50', material: '200' }); await flash('Arbetet är registrerat – arbetskostnad 1 800,00 kr exkl. moms');
  await job({ customer: 'Utelåst', kind: 'lockout', hours: '1', rate: '800', surcharge: '100', done_on: day(10) }); await flash('Arbetet är registrerat – arbetskostnad 1 600,00 kr exkl. moms');
  await go(LS);
  const lr = (c) => `tr.ls-row[data-customer="${c}"]`;
  assert(await owner.locator(`${lr('Utelåst')} .ls-late`).count() === 1 && await owner.locator(`${lr('Eva')} .ls-late`).count() === 0, 'låssmed: ej fakturerad');
  assert(!nb(await owner.locator('body').innerText()).includes('198001011234') && nb(await owner.locator(lr('Eva')).innerText()).includes('19800101-XXXX'), 'låssmed: personnummer maskas');
  await click(LS, `${lr('Eva')} form.ls-invoice button`); await flash('Arbetet är fakturerat – 2 500,00 kr, ROT-avdrag 675,00 kr');
  await send(LS, 'form.ls-system', { name: 'Kv. Eken', owner: 'Brf Eken', signatory: 'Anna Ek' }, 'Lägg till system'); await flash('Låssystemet Kv. Eken är tillagt');
  const ks = '.ls-s[data-system="Kv. Eken"] form.ls-key';
  await send(LS, ks, { holder: 'Lgh 1', authorized_by: 'Bo' }, 'Lämna ut nyckel'); await flash('Bara systemets behöriga beställare får beställa nycklar till Kv. Eken');
  await send(LS, ks, { holder: 'Lgh 1', authorized_by: 'anna ek' }, 'Lämna ut nyckel'); await flash('Nyckel 1 i Kv. Eken är utlämnad');
  await send(LS, ks, { holder: 'Lgh 2', authorized_by: 'Anna Ek' }, 'Lämna ut nyckel'); await flash('Nyckel 2 i Kv. Eken är utlämnad');
  await go(LS); assert(await val('.ls-s[data-system="Kv. Eken"] .ls-count') === '2', 'låssmed: nycklar');
  log('Del 1: låssmed – tillägg för kväll/natt, ROT för låsbyte hos privatperson men inte utryckning, maskat personnummer, nycklar bara via behörig beställare');

  // ================= Del 2: glasmästeri =================
  const GL = B + '/glasmasteri';
  const glass = (vals) => send(GL, 'form.gl-new', { day: TODAY, ...vals }, 'Fakturera');
  await glass({ customer: 'Per', pnr: '19800101-1234', labour: '1000', material: '600' }); await flash('Glasarbetet är fakturerat – 2 000,00 kr, kunden betalar 1 625,00 kr, ROT-avdrag 375,00 kr');
  await glass({ customer: 'Fel', deductible: '500', labour: '1000' }); await flash('Ange försäkringsbolaget');
  await glass({ customer: 'Liten', insurer: 'If', deductible: '5000', labour: '100' }); await flash('Självrisken är större än fakturan');
  await glass({ customer: 'Försäkrad', insurer: 'If', deductible: '500', labour: '1000', material: '600', day: day(40) }); await flash('Glasarbetet är fakturerat – 2 000,00 kr, kunden betalar 500,00 kr, försäkringsbolaget 1 500,00 kr');
  await glass({ customer: 'Ny skada', insurer: 'Folksam', deductible: '300', labour: '400' }); await flash('kunden betalar 300,00 kr, försäkringsbolaget 200,00 kr');
  const gr = (c) => `tr.gl-row[data-customer="${c}"]`;
  await go(GL); assert(await owner.locator(`${gr('Försäkrad')} .gl-late`).count() === 1 && await owner.locator(`${gr('Ny skada')} .gl-late`).count() === 0, 'glas: obetald försäkring');
  await send(GL, `${gr('Ny skada')} form.gl-paid`, {}, 'Försäkringen betald'); await flash('Försäkringsbolagets betalning på 200,00 kr är bokförd');
  await go(GL); assert(await owner.locator(`${gr('Ny skada')} form.gl-paid`).count() === 0, 'glas: betald');
  log('Del 2: glasmästeri – ROT för privatperson, försäkringsärende med självrisk hos kunden och fordran på försäkringsbolaget, betalning och obetalda efter 30 dagar');

  // ================= Del 3: dans- och musikskola =================
  const AS = B + '/kulturskola';
  const tStart = day(70), tEnd = day(-50);
  await send(AS, 'form.as-term', { name: 'HT', starts_on: tStart, ends_on: tEnd }, 'Lägg till termin'); await flash('Terminen HT är tillagd');
  const tc = '.as-t[data-term="HT"]';
  await send(AS, `${tc} form.as-enroll`, { student: 'Lisa', course: 'Balett', fee: '2500' }, 'Anmäl'); await flash('Lisa är anmäld – avgift 2 500,00 kr');
  await send(AS, `${tc} form.as-enroll`, { student: 'Olle', course: 'Balett', fee: '2500' }, 'Anmäl', ['sibling']); await flash('Olle är anmäld – avgift 2 250,00 kr med syskonrabatt');
  await send(AS, `${tc} form.as-enroll`, { student: 'Lisa', course: 'Balett', fee: '2500' }, 'Anmäl'); await flash('Lisa är redan anmäld till Balett');
  await go(AS); assert(await owner.locator(`${tc} .as-unpaid`).count() === 2, 'kulturskola: obetalda');
  await click(AS, `${tc} form.as-recognize button`); await flash('Det finns inga betalda avgifter att intäktsföra');
  await send(AS, `${tc} tr.as-erow[data-student="Lisa"] form.as-pay`, {}, 'Betald'); await flash('Avgiften är bokförd – 2 000,00 kr exkl. moms som förutbetald intäkt');
  const ms = months(tStart, tEnd), first = Math.round(200000 / ms.length);
  await click(AS, `${tc} form.as-recognize button`); await flash(`${ms[0]}: ${krs(first)} kr är intäktsfört`);
  await go(AS); assert(await val(`${tc} .as-deferred`) === nb(krs(200000 - first)), 'kulturskola: kvar ' + await val(`${tc} .as-deferred`));
  await send(AS, 'form.as-ticket', { event: 'Vårshow', gross: '1060', day: TODAY }, 'Bokför biljetter'); await flash('Biljettintäkten är bokförd – moms 6 % 60,00 kr');
  log('Del 3: dans- och musikskola – syskonrabatt, terminsavgift som förutbetald intäkt, månadsvis intäktsföring, biljetter 6 % och obetalda anmälningar');

  // ================= Del 4: yrkesfiske =================
  const FI = B + '/fiske';
  await send(FI, 'form.fi-land', { species: 'Torsk', kg: '40', buyer: 'Fiskauktion', day: TODAY }, 'Registrera landning'); await flash('Landningen av 40 kg Torsk är registrerad');
  await send(FI, 'form.fi-land', { species: 'Sill', kg: '100', buyer: 'Fiskauktion', day: day(10) }, 'Registrera landning'); await flash('Landningen av 100 kg Sill är registrerad');
  await send(FI, 'tr.fi-row[data-species="Torsk"] form.fi-note', { note_no: 'N1', net: '1000' }, 'Bokför nota'); await flash('Avräkningsnotan är bokförd – 1 120,00 kr inkl. moms, 25,00 kr/kg');
  await go(FI);
  assert(await owner.locator('tr.fi-row[data-species="Sill"] .fi-late').count() === 1 && await val('tr.fi-sp[data-species="Torsk"] .fi-avg') === '25,00', 'fiske: nota saknas och snittpris');
  const fcost = (vals) => send(FI, 'form.fi-cost', { day: TODAY, ...vals }, 'Bokför kostnad');
  await fcost({ kind: 'licence', gross: '500' }); await flash('Kostnaden är bokförd – 500,00 kr, ingående moms 0,00 kr');
  await fcost({ kind: 'fuel', description: 'Diesel', gross: '1250' }); await flash('Kostnaden är bokförd – 1 000,00 kr, ingående moms 250,00 kr');
  log('Del 4: yrkesfiske – landningar per art, avräkningsnota med 12 % moms och kilopris, licens utan moms och bränsle med 25 %');

  // ================= Del 5: sågverk =================
  const SW = B + '/sagverk';
  const dl = (vals, boxes = []) => send(SW, 'form.sw-deliver', vals, 'Registrera leverans', boxes);
  await dl({ seller: 'Skog AB', delivered_on: TODAY }, ['registered']); await flash('Leveransen är registrerad som nummer');
  await dl({ seller: 'Privat Pelle', delivered_on: day(20) }); await flash('Leveransen är registrerad som nummer');
  await dl({ seller: 'Sen Sven', delivered_on: day(20) }); await flash('Leveransen är registrerad som nummer');
  const sw = (s) => `tr.sw-row[data-seller="${s}"]`;
  await send(SW, `${sw('Skog AB')} form.sw-measure`, { m3: '20', price: '450' }, 'Mät in'); await flash('Inmätningen är bokförd – 9 000,00 kr exkl. moms, moms 2 250,00 kr');
  await send(SW, `${sw('Privat Pelle')} form.sw-measure`, { m3: '10', price: '400' }, 'Mät in'); await flash('Inmätningen är bokförd – 4 000,00 kr exkl. moms, ingen moms');
  await send(SW, 'form.sw-batch', { logs_m3: '40', sawn_m3: '20', day: TODAY }, 'Registrera'); await flash('Det finns bara 30 m³fub inmätt timmer i lager');
  await send(SW, 'form.sw-batch', { logs_m3: '25', sawn_m3: '12', day: TODAY }, 'Registrera'); await flash('Sågningen är registrerad – utbyte 48 %');
  const sale = (vals) => send(SW, 'form.sw-sell', { day: TODAY, ...vals }, 'Fakturera');
  await sale({ product: 'sawn', buyer: 'Bygg AB', m3: '15', net: '30000' }); await flash('Det finns bara 12 m³ sågade trävaror i lager');
  await sale({ product: 'sawn', buyer: 'Bygg AB', m3: '10', net: '20000' }); await flash('Försäljningen är fakturerad – 25 000,00 kr inkl. moms');
  await sale({ product: 'chips', buyer: 'Värmeverket', m3: '5', net: '1000' }); await flash('Försäljningen är fakturerad – 1 250,00 kr inkl. moms');
  await go(SW);
  assert(await val('.sw-logs') === '5' && await val('.sw-sawn') === '2' && await owner.locator(`${sw('Sen Sven')} .sw-late`).count() === 1, 'sågverk: lager och ej inmätt');
  log('Del 5: sågverk – timmer med moms från registrerad och utan från privat säljare, sågning med utbyte och lagerkontroll, försäljning av trävaror och flis');

  // Att göra-listan
  await go(B);
  const home = nb(await owner.locator('body').innerText());
  for (const s of ['Låssmedsarbetensominteärfaktureradeinomenvecka', 'Fordringarpåförsäkringsbolagobetaldaefter30dagar', 'Obetaldaterminsavgifternärterminenharbörjat', 'Landningarutanavräkningsnotaefterenvecka', 'Timmerleveransersominteärinmättainomtvåveckor'])
    assert(home.includes(s), 'översikt: ' + s);

  await browser.close(); mailServer.close(); viesServer.close();
  console.log('Omgång 67: alla steg gick igenom');
})().catch((e) => { console.error(e); process.exit(1); });
