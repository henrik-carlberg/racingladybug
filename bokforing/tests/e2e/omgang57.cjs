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

  const B = await newCompany('Bank 57 AB', '560857000');
  const MM = String(new Date().getMonth() + 1).padStart(2, '0');
  const TODAY = day(0), MONTHSTR = TODAY.slice(0, 7);
  // Fjolårets räkenskapsår behövs för pantlån som lämnades ut före årsskiftet
  if (new Date(Date.now() - 100 * 864e5).getFullYear() >= YEAR) {
    await owner.goto(B + '/installningar');
    await owner.fill('form:has(button:has-text("Lägg till")) input[name=start]', `${YEAR - 1}-01-01`);
    await owner.fill('form:has(button:has-text("Lägg till")) input[name=end]', `${YEAR - 1}-12-31`);
    await owner.click('form:has(input[name=end]) button:has-text("Lägg till")');
    await owner.locator('text=Räkenskapsåret är tillagt').waitFor();
  }

  // ================= Del 1: konsthandel och följerätt =================
  const AD = B + '/konsthandel';
  const work = async (o) => {
    await go(AD);
    const f = owner.locator('form.ad-new');
    await f.locator('input[name=title]').fill(o.title); await f.locator('input[name=artist]').fill(o.artist); await f.locator('select[name=mode]').selectOption(o.mode);
    if (o.pct) await f.locator('input[name=commission_pct]').fill(o.pct);
    if (o.purchase) await f.locator('input[name=purchase]').fill(o.purchase);
    if (o.resale) await f.locator('input[name=resale]').check();
    await f.locator('button:text-is("Lägg till")').click();
  };
  const sellArt = async (title, price) => { await go(AD); const r = owner.locator(`tr.ad-work[data-title="${title}"]`); await r.locator('input[name=price]').fill(price); await r.locator('button:text-is("Sälj")').click(); };
  await work({ title: 'Vårljus', artist: 'Anna Målare', mode: 'commission', pct: '40', resale: true }); await flash('Verket är tillagt');
  await sellArt('Vårljus', '50000'); await flash('Försäljningen är bokförd – moms 4 000,00 kr, följerätt 2 500,00 kr, konstnärens del 27 500,00 kr');
  await work({ title: 'Havet', artist: 'Bo Bildkonstnär', mode: 'own', purchase: '40000' }); await flash('Verket är inköpt och bokfört');
  await sellArt('Havet', '60000'); await flash('Försäljningen är bokförd – moms 4 000,00 kr, följerätt 2 800,00 kr');
  await work({ title: 'Självporträtt', artist: 'Eget', mode: 'artist' }); await flash('Verket är tillagt');
  await sellArt('Självporträtt', '11200'); await flash('Försäljningen är bokförd – moms 1 200,00 kr');
  await go(AD);
  assert(nb(await owner.locator('.ad-unreported').innerText()).includes('5300,00'), 'konst: följerätt att redovisa');
  await owner.locator('tr.ad-work[data-title="Vårljus"] button:has-text("Redovisa följerätt")').click(); await flash('Följerätten 2 500,00 kr är redovisad och betald');
  await go(AD);
  assert(nb(await owner.locator('.ad-unreported').innerText()).includes('2800,00'), 'konst: kvar att redovisa');
  log('Del 1: konsthandel och följerätt – förmedling med provision, VMB på inköpt verk, eget verk med 12 % moms och redovisning av följerätt');

  // ================= Del 2: friskola och förskola =================
  const SK = B + '/skola';
  const unit = async (name, form, kommun, rate) => {
    await go(SK);
    const f = owner.locator('form:has(button:has-text("Lägg till enhet"))');
    await f.locator('input[name=name]').fill(name); await f.locator('select[name=form]').selectOption(form); await f.locator('input[name=municipality]').fill(kommun); await f.locator('input[name=rate]').fill(rate);
    await f.locator('button:has-text("Lägg till enhet")').click(); await flash('Enheten är tillagd');
  };
  const grant = async (name, pupils, amount = '') => { await go(SK); const r = owner.locator(`tr.sk-unit[data-name="${name}"]`); await r.locator('input[name=pupils]').fill(pupils); await r.locator('input[name=amount]').fill(amount); await r.locator('button:has-text("Bokför bidrag")').click(); };
  await unit('Solrosens förskola', 'preschool', 'Lund', '12000'); await unit('Ekskolan', 'school', 'Malmö', '10000');
  await grant('Solrosens förskola', '20'); await flash('Bidraget 240 000,00 kr och momskompensation 14 400,00 kr är bokförda');
  await grant('Ekskolan', '30', '290000'); await flash('Bidraget 290 000,00 kr och momskompensation 17 400,00 kr är bokförda – avviker');
  await go(SK);
  assert(nb(await owner.locator('.sk-comp').innerText()) === '31800,00', 'skola: momskompensation');
  assert(await owner.locator('tr.sk-unit[data-name="Ekskolan"] .sk-dev').count() === 1, 'skola: avvikelse');
  await go(SK);
  { const f = owner.locator('form:has(button:has-text("Lägg till enhet"))'); await f.locator('input[name=name]').fill('Ekskolan'); await f.locator('input[name=municipality]').fill('Malmö'); await f.locator('input[name=rate]').fill('10000');
    await f.locator('button:has-text("Lägg till enhet")').click(); await flash('Enheten finns redan'); }
  log('Del 2: friskola och förskola – bidrag per elev, 6 % momskompensation och avvikelse mot elevantalet');

  // ================= Del 3: hemtjänst enligt LOV =================
  const HT = B + '/hemtjanst';
  const client = async (code, granted, rate) => {
    await go(HT);
    const f = owner.locator('form:has(button:has-text("Lägg till brukare"))');
    await f.locator('input[name=code]').fill(code); await f.locator('input[name=municipality]').fill('Lund'); await f.locator('input[name=granted_hours]').fill(granted); await f.locator('input[name=hourly_rate]').fill(rate);
    await f.locator('input[name=start_on]').fill(`${MONTHSTR}-01`);
    await f.locator('button:has-text("Lägg till brukare")').click();
  };
  await client('B-101', '40', '450'); await flash('Brukaren är tillagd');
  await client('B-102', '20', '450'); await flash('Brukaren är tillagd');
  await client('19800101-1234', '10', '450'); await flash('Ange en kod – inte personnummer');
  const performed = async (code, h) => { await go(HT); const r = owner.locator(`tr.ht-client[data-code="${code}"]`); await r.locator('input[name=performed_hours]').fill(h); await r.locator('button:has-text("Rapportera")').click(); };
  await performed('B-101', '42,5'); await flash('Utförd tid är fakturerad kommunen: 18 000,00 kr – 2,5 h över beviljad tid ersätts inte');
  await performed('B-102', '15'); await flash('Utförd tid är fakturerad kommunen: 6 750,00 kr');
  await go(HT);
  assert((await owner.locator('tr.ht-client[data-code="B-102"] .ht-pct').innerText()) === '75 %', 'hemtjänst: andel utförd');
  assert(nb(await owner.locator('.ht-total').innerText()) === '24750,00', 'hemtjänst: fakturerat');
  const ex = owner.locator('form.ht-extra');
  await ex.locator('select[name=client_id]').selectOption({ label: 'B-101' }); await ex.locator('input[name=description]').fill('Fönsterputs'); await ex.locator('input[name=amount]').fill('1000'); await ex.locator('input[name=rut]').check();
  await ex.locator('button:has-text("Bokför tilläggstjänst")').click(); await flash('Tilläggstjänsten är bokförd – moms 200,00 kr, RUT 500,00 kr begärs från Skatteverket');
  log('Del 3: hemtjänst enligt LOV – ersättning för utförd tid upp till beviljad, avvikelse, kodade brukare och tilläggstjänst med RUT');

  // ================= Del 4: begravningsbyrå =================
  const BG = B + '/begravning';
  await go(BG);
  await owner.fill('input[name=estate]', 'Dödsbo efter Karl Svensson'); await owner.click('button:has-text("Lägg upp uppdrag")'); await flash('Uppdraget är upplagt');
  const fun = () => owner.locator('section.bg-funeral[data-estate="Dödsbo efter Karl Svensson"]');
  const item = async (kind, desc, amount) => { await go(BG); const f = fun().locator('form.bg-add'); await f.locator('select[name=kind]').selectOption(kind); await f.locator('input[name=description]').fill(desc); await f.locator('input[name=amount]').fill(amount); await f.locator('button:has-text("Lägg till post")').click(); };
  await item('service', 'Begravningsarvode', '25000'); await flash('Tjänsten är tillagd och faktureras i slutfakturan');
  await item('service', 'Gravöppning', '3000'); await flash('OBS: kontrollera klassningen – posten ser ut som ett utlägg');
  await item('outlay', 'Dödsannons', '2000'); await flash('Utlägget är bokfört som fordran på dödsboet');
  await go(BG);
  await fun().locator('form.bg-adv input[name=amount]').fill('10000'); await fun().locator('button:has-text("Bokför förskott")').click(); await flash('Förskottet 10 000,00 kr är bokfört');
  await go(BG);
  assert((await fun().locator('tr.bg-item[data-description="Gravöppning"]').getAttribute('data-warn')) === '1', 'begravning: varning');
  assert(nb(await fun().locator('.bg-due').innerText()) === '20000,00', 'begravning: att betala');
  await fun().locator('button:has-text("Slutfakturera")').click(); await flash('Slutfakturan 30 000,00 kr är bokförd – moms 5 600,00 kr, att betala 20 000,00 kr');
  await go(BG);
  assert(await fun().locator('.bg-closed').count() === 1, 'begravning: slutfakturerad');
  log('Del 4: begravningsbyrå – utlägg som fordran på dödsboet, egna tjänster med moms, varning vid felklassning, förskott och slutfaktura');

  // ================= Del 5: pantbank =================
  const PB = B + '/pantbank';
  const pawn = async (o) => {
    await go(PB);
    const f = owner.locator('form.pb-new');
    await f.locator('input[name=number]').fill(o.no); await f.locator('input[name=item]').fill(o.item); await f.locator('input[name=valuation]').fill(o.val); await f.locator('input[name=principal]').fill(o.loan);
    await f.locator('input[name=months]').fill(o.months); await f.locator('input[name=lent_on]').fill(o.on);
    await f.locator('button:has-text("Betala ut")').click();
  };
  await pawn({ no: 'P-0', item: 'Halsband', val: '1000', loan: '2000', months: '3', on: TODAY }); await flash('Lånet får inte överstiga värderingen');
  await pawn({ no: 'P-1', item: 'Guldring', val: '8000', loan: '5000', months: '1', on: day(45) }); await flash('Lånet är utbetalt – förfaller');
  await pawn({ no: 'P-2', item: 'Klocka', val: '4000', loan: '3000', months: '3', on: TODAY }); await flash('Lånet är utbetalt');
  await pawn({ no: 'P-3', item: 'Kamera', val: '2000', loan: '1500', months: '1', on: day(45) }); await flash('Lånet är utbetalt');
  await go(PB);
  assert((await owner.locator('tr.pb-loan[data-number="P-1"]').getAttribute('data-overdue')) === '1', 'pantbank: förfallen');
  assert(nb(await owner.locator('.pb-outstanding').innerText()) === '9500,00', 'pantbank: utlånat');
  await owner.locator('tr.pb-loan[data-number="P-2"] button:has-text("Lös in")').click(); await flash('Panten är inlöst – ränta 75,00 kr, totalt 3 075,00 kr');
  const auc = async (no, proceeds) => { await go(PB); const r = owner.locator(`tr.pb-loan[data-number="${no}"]`); await r.locator('input[name=proceeds]').fill(proceeds); await r.locator('button:has-text("Auktion")').click(); };
  await auc('P-3', '1000'); await flash('Panten är såld – kreditförlust 500,00 kr');
  await auc('P-1', '7000'); await flash('Panten är såld – överskott 1 750,00 kr till pantsättaren');
  await go(PB);
  assert(nb(await owner.locator('.pb-surplus').innerText()) === '1750,00', 'pantbank: skuld till pantsättare');
  await owner.locator('tr.pb-loan[data-number="P-1"] button:has-text("Betala ut överskott")').click(); await flash('Överskottet 1 750,00 kr är utbetalt');
  log('Del 5: pantbank – lån mot pant, ränta per påbörjad månad, inlösen, auktion med överskott och kreditförlust samt utbetalning av överskott');

  await browser.close(); mailServer.close(); viesServer.close();
  console.log('Omgång 57: alla steg gick igenom');
})().catch((e) => { console.error(e); process.exit(1); });
