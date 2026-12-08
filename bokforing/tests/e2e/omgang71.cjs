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

  const B = await newCompany('Bank 71 AB', '560871000');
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

  const put = async (form, vals) => { for (const [k, v] of Object.entries(vals)) { const l = form.locator(`[name=${k}]`).first(); const tag = await l.evaluate((e) => (e.tagName === 'INPUT' && e.type === 'hidden' ? 'HIDDEN' : e.tagName));
    if (tag === 'SELECT') await l.selectOption(await l.evaluate((e, v) => { const o = [...e.options].find((o) => o.value === v || o.text.startsWith(v)); return o ? o.value : v; }, v));
    else if (tag === 'HIDDEN') await setHidden(l, v); else await l.fill(v); } };
  const send = async (url, sel, vals, label) => { await go(url); const f = owner.locator(sel).first(); await put(f, vals); await submit(f, label); };
  const kr = (o) => { const s = (Math.abs(o) / 100).toFixed(2).replace('.', ','); return (o < 0 ? '-' : '') + s.replace(/\B(?=(\d{3})+(?!\d))/g, ' '); };
  const DOM = Number(TODAY.slice(8)), PREVEND = day(DOM);
  const prevM = PREVEND.slice(0, 7);

  // ================= Del 1: frisör =================
  const SL = B + '/frisor';
  await send(SL, 'form.sl-day', { services: '5000', products: '1250', tips: '200' }, 'Bokför'); await flash('Dagskassan är bokförd – moms 1 250,00 kr');
  await send(SL, 'form.sl-day', { services: '100' }, 'Bokför'); await flash(`Dagskassan för ${TODAY} är redan bokförd`);
  await go(SL); assert(await val('.sl-tips') === '200,00kr', 'frisör: dricks ' + await val('.sl-tips'));
  await send(SL, 'form.sl-tips-form', { month: '2099-01', amount: '100' }, 'Flytta'); await flash('Lönemånaden har inte börjat');
  await send(SL, 'form.sl-tips-form', { month: prevM, amount: '300' }, 'Flytta'); await flash('Det finns bara 200,00 kr dricks att redovisa');
  await send(SL, 'form.sl-tips-form', { month: prevM, amount: '200' }, 'Flytta'); await flash('200,00 kr dricks är flyttad till lönen');
  await go(SL); assert(await owner.locator('form.sl-tips-form').count() === 0, 'frisör: dricks redovisad');
  await send(SL, 'form.sl-noshow', { customer: 'Cia', amount: '300' }, 'Bokför'); await flash('Avgiften för uteblivet besök är bokförd – moms 60,00 kr');
  await send(SL, 'form.sl-purchase', { supplier: 'Grossist', gross: '1250' }, 'Bokför inköp'); await flash('Inköpet är bokfört – moms 250,00 kr');
  await send(SL, 'form.sl-count', { counted: '800' }, 'Bokför inventering'); await flash('lagret har ökat med 800,00 kr');
  await send(SL, 'form.sl-count', { counted: '500' }, 'Bokför inventering'); await flash('lagret har minskat med 300,00 kr');
  await go(SL); assert(await val('.sl-stock') === '500,00', 'frisör: lager ' + await val('.sl-stock'));
  const chair = (vals) => send(SL, 'form.sl-chair', { tenant: 'Frisör Eva', net: '4000', start_on: day(DOM + 20), ...vals }, 'Lägg till');
  await chair({ orgnr: '811218-9875' }); await flash('Ogiltigt organisationsnummer');
  await chair({ orgnr: '811218-9876' }); await flash('Frisör Eva är tillagd som stolhyresgäst');
  await chair({ orgnr: '19811218-9876' }); await flash('Hyresgästen finns redan');
  const cr = 'tr.sl-chair-row[data-tenant="Frisör Eva"]';
  await go(B); assert(nb(await owner.locator('body').innerText()).includes('StolhyraattfaktureraellerF-skattattkontrollera'), 'översikt: stolhyra');
  await send(SL, `${cr} form.sl-invoice`, {}, 'Fakturera'); await flash('Kontrollera F-skatten för Frisör Eva innan stolhyran faktureras');
  await send(SL, `${cr} form.sl-ftax`, {}, 'Markera'); await flash('F-skatten för Frisör Eva är kontrollerad');
  await send(SL, `${cr} form.sl-invoice`, {}, 'Fakturera'); await flash('Stolhyran är fakturerad – 5 000,00 kr');
  await go(SL); const stext = nb(await owner.locator('body').innerText());
  assert(stext.includes('811218-XXXX') && !stext.includes('811218-9876') && await owner.locator(`${cr} form.sl-invoice`).count() === 0, 'frisör: maskerat och fakturerat');
  log('Del 1: frisör – dagskassa med dricks som flyttas till lönen, uteblivet besök med moms, produktlager med inventering och stolhyra som kräver kontrollerad F-skatt');

  // ================= Del 2: laddstationer =================
  const EV = B + '/laddning';
  await send(EV, 'form.ev-point', { name: 'Garage', location: 'Storgatan 1' }, 'Lägg till'); await flash('Laddpunkten Garage är tillagd');
  await send(EV, 'form.ev-point', { name: 'Garage' }, 'Lägg till'); await flash('Det finns redan en laddpunkt som heter Garage');
  const ent = (vals) => send(EV, 'form.ev-entry[data-name="Garage"]', vals, 'Bokför');
  await ent({ kind: 'direct', amount: '500', kwh: '100' }); await flash('Laddningen är bokförd – moms 100,00 kr');
  await ent({ kind: 'direct', amount: '500', kwh: '' }); await flash('Ange kWh');
  await ent({ kind: 'roaming', amount: '1000', kwh: '200', operator: 'Laddnät', period: prevM, fee: '125' }); await flash('Roamingavräkningen är bokförd – moms 200,00 kr');
  await ent({ kind: 'roaming', amount: '1000', kwh: '200', operator: 'Laddnät', period: prevM, fee: '125' }); await flash(`Roaming från Laddnät för ${prevM} är redan avräknad för Garage`);
  await ent({ kind: 'roaming', amount: '100', kwh: '20', operator: 'Annat', period: MONTHSTR, fee: '0' }); await flash('Roaming avräknas för avslutade månader');
  await ent({ kind: 'electricity', amount: '250', kwh: '400' }); await flash('Elfakturan är bokförd');
  await ent({ kind: 'invest', amount: '50000' }); await flash('Investeringen är bokförd');
  await ent({ kind: 'grant', amount: '50000' }); await flash('Bidraget är större än laddpunktens kvarvarande anskaffningsvärde');
  await ent({ kind: 'grant', amount: '10000' }); await flash('Bidraget är bokfört');
  const pr = 'tr.ev-point-row[data-name="Garage"]';
  await go(EV); assert(await val(`${pr} .ev-margin`) === '1000,00' && await val(`${pr} .ev-book`) === '30000,00', 'laddning: marginal ' + await val(`${pr} .ev-margin`) + ' anskaffning ' + await val(`${pr} .ev-book`));
  await send(EV, 'form.ev-sub', { customer: 'Bostadsrätten', gross: '1500', starts_on: day(DOM + 20) }, 'Bokför'); await flash('Abonnemanget är bokfört – moms 300,00 kr');
  await go(B); assert(nb(await owner.locator('body').innerText()).includes('Laddabonnemangattintäktsföraförförramånaden'), 'översikt: abonnemang');
  await send(EV, 'form.ev-recognize', { month: prevM }, 'Intäktsför'); await flash('100,00 kr är intäktsfört');
  await go(EV); assert(await val('tr.ev-sub-row .ev-recognized') === '100,00' && await owner.locator('form.ev-recognize').count() === 0, 'laddning: intäktsfört');
  log('Del 2: laddstationer – direktladdning och roaming med operatörsavgift en gång per månad, el, marginal per laddpunkt, bidrag som minskar anskaffningsvärdet och abonnemang över 12 månader');

  // ================= Del 3: destilleri =================
  const DY = B + '/destilleri';
  await send(DY, 'form.dy-start', { name: 'Fat 1', kind: 'Whisky', started_on: day(DOM + 20) }, 'Starta'); await flash('Tillverkningen Fat 1 är startad');
  await send(DY, 'form.dy-start', { name: 'Fat 1' }, 'Starta'); await flash('Det finns redan en tillverkning som heter Fat 1');
  const dop = 'div.dy-open[data-name="Fat 1"]';
  await send(DY, `${dop} form.dy-cost-form`, { what: 'Malt', gross: '1250', rate: '25', day: day(DOM + 20) }, 'Bokför kostnad'); await flash('Kostnaden är bokförd på tillverkningen – 1 000,00 kr exkl. moms');
  await send(DY, `${dop} form.dy-cost-form`, { what: 'Ekfat', gross: '3000', rate: '25', day: day(DOM + 20) }, 'Bokför kostnad'); await flash('2 400,00 kr exkl. moms');
  await send(DY, `${dop} form.dy-gauge`, { liters: '200', abv: '97', day: day(DOM + 20) }, 'Spara'); await flash('Ange alkoholhalten i procent');
  await send(DY, `${dop} form.dy-gauge`, { liters: '200', abv: '63,5', day: day(DOM + 20) }, 'Spara'); await flash('Mätningen är sparad – 127 liter ren alkohol');
  await send(DY, `${dop} form.dy-gauge`, { liters: '190', abv: '63,5', day: day(DOM + 5) }, 'Spara'); await flash('Mätningen är sparad – 120,65 liter ren alkohol, 5 % avdunstat');
  await send(DY, `${dop} form.dy-bottle`, { liters: '250', abv: '40', day: day(DOM + 3) }, 'Buteljera'); await flash('Tillverkningen är buteljerad – 100 liter ren alkohol');
  const dr = 'tr.dy-batch-row[data-name="Fat 1"]';
  await go(DY); assert(await owner.locator(dop).count() === 0 && await val(`${dr} .dy-loss`) === '5%' && await val(`${dr} .dy-cost`) === '3400,00', 'destilleri: buteljerad');
  const dsell = (vals) => send(DY, 'form.dy-sell', { batch_id: 'Fat 1', buyer: 'Kund', day: PREVEND, ...vals }, 'Bokför');
  await dsell({ channel: 'systembolaget', liters: '251', net: '1000' }); await flash('Det finns bara 250 liter kvar av Fat 1');
  await dsell({ channel: 'systembolaget', liters: '100', net: '20000' }); await flash('Försäljningen är bokförd – 40 liter ren alkohol, moms 5 000,00 kr');
  await dsell({ channel: 'export', buyer: 'Importer Inc', liters: '50', net: '10000', day: TODAY }); await flash('Försäljningen är bokförd – 20 liter ren alkohol utan moms');
  await go(B); assert(nb(await owner.locator('body').innerText()).includes('Månadermedalkoholskattattbokföra'), 'översikt: alkoholskatt');
  await send(DY, 'form.dy-declare', { month: prevM, rate: '0,01' }, 'Bokför skatt'); await flash('Skattesatsen ger ingen skatt');
  await send(DY, 'form.dy-declare', { month: prevM }, 'Bokför skatt'); await flash(`Alkoholskatten för ${prevM} är bokförd – 20 644,00 kr`);
  await go(DY); assert(await owner.locator('form.dy-declare').count() === 0, 'destilleri: deklarerat');
  await dsell({ channel: 'trade', liters: '10', net: '2000' }); await flash(`Alkoholskatten för ${prevM} eller senare är redan deklarerad`);
  await dsell({ channel: 'trade', liters: '10', net: '2000', day: TODAY }); await flash('Försäljningen är bokförd – 4 liter ren alkohol, moms 500,00 kr');
  await go(DY); assert(await val(`${dr} .dy-left`) === '90', 'destilleri: kvar ' + await val(`${dr} .dy-left`));
  log('Del 3: destilleri – kostnader på fat, mätningar som visar avdunstning, buteljering, försäljning i Sverige och export utan moms och alkoholskatt per månad som låser månaden');

  // ================= Del 4: massage =================
  const MS = B + '/massage';
  const treat = (vals) => send(MS, 'form.ms-treat', { customer: 'Dan', ...vals }, 'Bokför');
  await treat({ treatment: 'spa', portal: 'Epassi', gross: '800' }); await flash('Spabehandling räknas inte som skattefri friskvård och kan inte betalas via friskvårdsportal');
  await treat({ treatment: 'classic', portal: 'Epassi', gross: '800' }); await flash('Behandlingen är bokförd – moms 160,00 kr');
  await treat({ treatment: 'spa', gross: '1000' }); await flash('Behandlingen är bokförd – moms 200,00 kr');
  const card = (vals) => send(MS, 'form.ms-card', vals, 'Bokför');
  await card({ customer: 'Eva', treatment: 'classic', clips: '1', gross: '1000' }); await flash('Ange antal klipp (2–100)');
  await card({ customer: 'Eva', treatment: 'classic', clips: '3', gross: '1000', portal: 'Epassi' }); await flash('Klippkortet är bokfört – moms 200,00 kr');
  await card({ customer: 'Gammal', treatment: 'sport', clips: '5', gross: '1250', sold_on: day(370) }); await flash('Klippkortet är bokfört – moms 250,00 kr');
  const mc = (c) => `tr.ms-card-row[data-customer="${c}"]`;
  await send(MS, `${mc('Eva')} form.ms-clip`, {}, 'Klipp'); await flash('Klippet är intäktsfört – 2 klipp kvar');
  await go(MS); assert(await val(`${mc('Eva')} .ms-recognized`) === '266,67' && await owner.locator(`${mc('Gammal')}[data-overdue="1"]`).count() === 1, 'massage: klipp och utgånget');
  await go(B); assert(nb(await owner.locator('body').innerText()).includes('Utgångnaklippkortattintäktsföra'), 'översikt: klippkort');
  await send(MS, `${mc('Gammal')} form.ms-expire`, {}, 'Avsluta'); await flash('Klippkortet har gått ut – 1 000,00 kr är intäktsfört');
  const settle = (vals) => send(MS, 'form.ms-settle', { portal: 'Epassi', ...vals }, 'Bokför');
  await settle({ gross: '2000' }); await flash('Det finns bara 1800,00 kr att avräkna mot Epassi');
  await settle({ gross: '1800', fee: '100' }); await flash('Avräkningen är bokförd – 1 700,00 kr utbetalt');
  await go(MS); assert(await owner.locator('tr.ms-open-row').count() === 0, 'massage: portal avräknad');
  log('Del 4: massage – friskvårdsportal bara för friskvård, klippkort som intäktsförs per klipp och när de gått ut, avräkning från portal med avgift');

  // ================= Del 5: foodtruck =================
  const FK = B + '/foodtruck';
  const place = (vals) => send(FK, 'form.fk-place', vals, 'Lägg till');
  await place({ name: 'Torget', fee_kind: 'share', share: '10' }); await flash('Torget är tillagd');
  await place({ name: 'Torget', fee_kind: 'none' }); await flash('Det finns redan en plats som heter Torget');
  await place({ name: 'Marknad', fee_kind: 'share' }); await flash('Ange arrangörens andel i procent');
  await place({ name: 'Festivalen', fee_kind: 'fixed', fixed_fee: '3000' }); await flash('Festivalen är tillagd');
  const fday = (vals) => send(FK, 'form.fk-day', vals, 'Bokför');
  await fday({ place_id: 'Torget', food: '1120', goods: '250', day: day(10) }); await flash('Dagskassan är bokförd – moms 170,00 kr');
  await fday({ place_id: 'Torget', food: '100', day: day(10) }); await flash(`Dagskassan för Torget ${day(10)} är redan bokförd`);
  await fday({ place_id: 'Torget', food: '2240', day: day(9) }); await flash('Dagskassan är bokförd – moms 240,00 kr');
  await fday({ place_id: 'Festivalen', food: '5600', goods: '1250' }); await flash('Dagskassan är bokförd – moms 850,00 kr');
  const fr = (n) => `tr.fk-place-row[data-name="${n}"]`;
  await go(FK); assert(await val(`${fr('Torget')} .fk-net`) === '3200,00' && await val(`${fr('Torget')} .fk-fee`) === '320,00' && await val(`${fr('Festivalen')} .fk-after`) === '3000,00', 'foodtruck: jämförelse');
  assert(await owner.locator(`${fr('Torget')}[data-due="1"]`).count() === 1 && await owner.locator(`${fr('Festivalen')}[data-due="0"]`).count() === 1, 'foodtruck: förfallen avgift');
  await go(B); assert(nb(await owner.locator('body').innerText()).includes('Arrangörsavgifterattavräkna'), 'översikt: arrangörsavgift');
  await send(FK, `${fr('Torget')} form.fk-fee-form`, {}, 'Bokför avgift'); await flash('Platsavgiften är bokförd – 400,00 kr inkl. moms');
  await go(FK); assert(nb(await owner.locator(fr('Torget')).innerText()).includes('Avräknad'), 'foodtruck: avräknad');
  await send(FK, 'form.fk-purchase', { what: 'Bröd', gross: '1120', rate: '12' }, 'Bokför inköp'); await flash('Inköpet är bokfört på lager – 1 000,00 kr exkl. moms');
  await send(FK, 'form.fk-waste', { what: 'Bröd', cost: '2000' }, 'Bokför svinn'); await flash('Lagret är bara värt 1000,00 kr');
  await send(FK, 'form.fk-waste', { what: 'Bröd', cost: '100' }, 'Bokför svinn'); await flash('Svinnet är bokfört – 100,00 kr');
  await send(FK, 'form.fk-count', { counted: '600' }, 'Bokför inventering'); await flash('Inventeringen är bokförd – förbrukning 300,00 kr');
  await send(FK, 'form.fk-waste', { what: 'Bröd', cost: '10', day: day(1) }, 'Bokför svinn'); await flash(`Senaste inventeringen är ${TODAY}`);
  await go(FK); assert(await val('.fk-stock') === '600,00kr', 'foodtruck: lager ' + await val('.fk-stock'));
  log('Del 5: foodtruck – dagskassa per plats med 12 och 25 %, arrangörsavgift som andel eller fast belopp, jämförelse per plats och råvarulager med svinn och inventering');

  // ================= Del 6: momsrutor =================
  await go(`${B}/rapporter/moms?from=${MONTHSTR}-01&to=${TODAY}`);
  await owner.locator('details.vat-sales summary').click();
  const vb = async (a) => nb(await owner.locator(`tr.vat-sale[data-account="${a}"] .vat-sale-box`).innerText());
  for (const [a, b] of [[3235, '05'], [3236, '05'], [3237, '05'], [3238, '05'], [3239, '05'], [3240, '05'], [3241, '36'], [3242, '05'], [3243, '05'], [3244, '05']]) assert(await vb(a) === b, `moms: konto ${a} i ruta ${await vb(a)}`);
  log('Del 6: momsdeklarationen – export av sprit i ruta 36 och branschkontona i ruta 05');

  await go(B);
  const home = nb(await owner.locator('body').innerText());
  for (const s of ['StolhyraattfaktureraellerF-skattattkontrollera', 'Laddabonnemangattintäktsföra', 'Månadermedalkoholskattattbokföra', 'Utgångnaklippkortattintäktsföra', 'Arrangörsavgifterattavräkna']) assert(!home.includes(s), 'översikt kvar: ' + s);

  await browser.close(); mailServer.close(); viesServer.close();
  console.log('Omgång 71: alla steg gick igenom');
})().catch((e) => { console.error(e); process.exit(1); });
