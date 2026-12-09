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

  const B = await newCompany('Bank 72 AB', '560872000');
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
  const homeHas = async (s) => { await go(B); return nb(await owner.locator('body').innerText()).includes(s); };

  // ================= Del 1: bensinstation =================
  const FS = B + '/bensinstation';
  const fday = (vals) => send(FS, 'form.fs-day', vals, 'Bokför');
  await fday({ fuel: '10000', liters: '500', food: '1120', goods: '250', wash: '125', day: day(DOM + 5) }); await flash('Dagskassan är bokförd – moms 195,00 kr');
  await fday({ wash: '100', day: day(DOM + 5) }); await flash(`Dagskassan för ${day(DOM + 5)} är redan bokförd`);
  await fday({ fuel: '100', day: day(DOM + 4) }); await flash('Ange sålda liter drivmedel');
  await fday({ fuel: '2000', liters: '100', wash: '250' }); await flash('Dagskassan är bokförd – moms 50,00 kr');
  assert(await homeHas('Månadermeddrivmedelattavräknamedoljebolaget'), 'översikt: avräkning oljebolag');
  await send(FS, 'form.fs-settle', { period: prevM, commission: '9000' }, 'Bokför avräkning'); await flash('Provisionen är större än drivmedelskassan');
  await send(FS, 'form.fs-settle', { period: prevM, commission: '400' }, 'Bokför avräkning'); await flash('Avräkningen med oljebolaget är bokförd – 9 500,00 kr utbetalt');
  await go(FS); assert(await owner.locator('form.fs-settle').count() === 0, 'bensinstation: avräknat');
  await fday({ food: '100', day: day(DOM + 4) }); await flash(`Drivmedel för ${prevM} är redan avräknat med oljebolaget`);
  await send(FS, 'form.fs-card', { customer: 'Taxi AB', washes: '5', gross: '500' }, 'Bokför'); await flash('Tvättkortet är bokfört – moms 100,00 kr');
  await send(FS, 'tr.fs-card-row[data-customer="Taxi AB"] form.fs-wash', {}, 'Tvätt'); await flash('Tvätten är intäktsförd – 4 tvättar kvar');
  await go(FS); assert(await val('tr.fs-card-row .fs-recognized') === '80,00', 'bensinstation: tvätt ' + await val('tr.fs-card-row .fs-recognized'));
  await send(FS, 'form.fs-pump', { name: 'Pump 1', reading: '10000', day: day(DOM + 6) }, 'Lägg till'); await flash('Pumpen Pump 1 är tillagd');
  const pump = 'tr.fs-pump-row[data-name="Pump 1"] form.fs-read';
  await send(FS, pump, { reading: '10510', day: day(DOM + 3) }, 'Spara'); await flash('Avläsningen är sparad – 510 liter sedan förra');
  await send(FS, pump, { reading: '10000' }, 'Spara'); await flash('Mätaren stod på 10510 vid förra avläsningen');
  await go(FS); assert(await val(`tr.fs-meter-row[data-month="${prevM}"] .fs-gap`) === '10', 'bensinstation: mätarskillnad ' + await val(`tr.fs-meter-row[data-month="${prevM}"] .fs-gap`));
  log('Del 1: bensinstation – drivmedel i kommission som avräknas per månad med provision och låser månaden, butik och tvätt, tvättkort och pumpmätare mot kassans liter');

  // ================= Del 2: musiker =================
  const MU = B + '/artist';
  await send(MU, 'form.mu-tour', { name: 'Vårturné', budget: '20000' }, 'Lägg till'); await flash('Turnén Vårturné är tillagd');
  await send(MU, 'form.mu-tour', { name: 'Vårturné' }, 'Lägg till'); await flash('Det finns redan en turné som heter Vårturné');
  const gig = (vals) => send(MU, 'form.mu-gig', vals, 'Fakturera');
  await gig({ venue: 'Klubben', fee: '10000', agent_pct: '60', tour_id: 'Vårturné' }); await flash('Ange agentens provision (0–50 %)');
  await gig({ venue: 'Klubben', fee: '10000', agent_pct: '15', tour_id: 'Vårturné', day: day(40) }); await flash('Gaget är fakturerat – 10 600,00 kr inkl. moms');
  await gig({ venue: 'Festivalen', fee: '20000', tour_id: 'Vårturné' }); await flash('Gaget är fakturerat – 21 200,00 kr inkl. moms');
  assert(await homeHas('Gagesomintebetalatspå30dagar'), 'översikt: obetalt gage');
  await send(MU, 'tr.mu-gig-row[data-venue="Klubben"] form.mu-paid', {}, 'Betald'); await flash('Gaget är betalt – 10 600,00 kr');
  const tcost = (vals) => send(MU, 'tr.mu-tour-row[data-name="Vårturné"] form.mu-cost', vals, 'Bokför');
  await tcost({ what: 'Hotell', gross: '1120', rate: '12' }); await flash('Turnékostnaden är bokförd – 1 000,00 kr exkl. moms');
  await tcost({ what: 'Buss', gross: '5000', rate: '25' }); await flash('Turnékostnaden är bokförd – 4 000,00 kr exkl. moms');
  const tr = 'tr.mu-tour-row[data-name="Vårturné"]';
  await go(MU); assert(await val(`${tr} .mu-result`) === '23500,00' && await val(`${tr} .mu-left`) === '15000,00', 'musiker: turné ' + await val(`${tr} .mu-result`));
  const roy = (vals) => send(MU, 'form.mu-royalty', vals, 'Bokför');
  await roy({ society: 'STIM', period: '2026-H1', net: '1000', rate: '6' }); await flash('Ersättningen är bokförd – moms 60,00 kr');
  await roy({ society: 'STIM', period: '2026-H1', net: '1000', rate: '6' }); await flash('Ersättningen från STIM för 2026-H1 är redan bokförd');
  await roy({ society: 'SAMI', period: '2026', net: '500', rate: '0' }); await flash('Ersättningen är bokförd utan moms');
  await send(MU, 'form.mu-buy', { units: '100', gross: '5000' }, 'Bokför inköp'); await flash('Inköpet är bokfört på lager – 4 000,00 kr exkl. moms');
  await send(MU, 'form.mu-sell', { units: '101', gross: '100' }, 'Bokför försäljning'); await flash('Det finns bara 100 st i lager');
  await send(MU, 'form.mu-sell', { units: '30', gross: '7500' }, 'Bokför försäljning'); await flash('Försäljningen är bokförd – moms 1 500,00 kr');
  await go(MU); assert(await val('.mu-stock') === '70st' && await val('.mu-value') === '2800,00', 'musiker: lager ' + await val('.mu-value'));
  log('Del 2: musiker – gage med 6 % moms och agentprovision, betalning, turnékostnader mot budget och resultat per turné, upphovsrättsersättningar och merchandise med genomsnittskostnad');

  // ================= Del 3: filmproduktion =================
  const FP = B + '/filmproduktion';
  await send(FP, 'form.fp-start', { name: 'Fjällfilmen', budget: '10000', planned_on: day(1) }, 'Starta'); await flash('Produktionen Fjällfilmen är startad');
  await send(FP, 'form.fp-start', { name: 'Fjällfilmen' }, 'Starta'); await flash('Det finns redan en produktion som heter Fjällfilmen');
  const fo = 'div.fp-open[data-name="Fjällfilmen"]';
  await send(FP, `${fo} form.fp-cost-form`, { what: 'Kamerahyra', gross: '12500', rate: '25', day: day(20) }, 'Bokför kostnad'); await flash('Kostnaden är bokförd – 10 000,00 kr exkl. moms');
  await send(FP, `${fo} form.fp-cost-form`, { what: 'Catering', gross: '1120', rate: '12', day: day(20) }, 'Bokför kostnad'); await flash('budgeten är överskriden');
  await send(FP, `${fo} form.fp-support`, { party: 'Filminstitutet', amount: '4000', day: day(15) }, 'Bokför stöd'); await flash('Produktionsstödet är bokfört – 4 000,00 kr');
  await send(FP, `${fo} form.fp-presale`, { party: 'Tv-kanalen', gross: '12500', day: day(10) }, 'Bokför förköp'); await flash('Förköpet är bokfört – moms 2 500,00 kr');
  assert(await homeHas('Filmproduktionerförsenademotplaneradleverans'), 'översikt: försenad film');
  await send(FP, `${fo} form.fp-deliver`, {}, 'Levererad'); await flash('Produktionen är levererad – resultat vid leverans 3 000,00 kr');
  await go(FP); assert(await owner.locator(fo).count() === 0, 'film: levererad');
  const fsale = (vals) => send(FP, 'form.fp-sale[data-name="Fjällfilmen"]', vals, 'Fakturera');
  await fsale({ market: 'eu', buyer: 'Filmverleih GmbH', net: '2000' }); await flash('Ange köparens momsregistreringsnummer i ett annat EU-land');
  await fsale({ market: 'eu', buyer: 'Filmverleih GmbH', vat_no: 'DE123456789', net: '2000' }); await flash('Licensen är fakturerad utan moms');
  await fsale({ market: 'world', buyer: 'Distributor Inc', net: '3000' }); await flash('Licensen är fakturerad utan moms');
  await fsale({ market: 'se', buyer: 'Biografkedjan', net: '1000' }); await flash('Licensen är fakturerad – moms 250,00 kr');
  await go(FP); assert(await val('tr.fp-row[data-name="Fjällfilmen"] .fp-result') === '9000,00', 'film: resultat ' + await val('tr.fp-row[data-name="Fjällfilmen"] .fp-result'));
  log('Del 3: filmproduktion – kostnader mot budget, produktionsstöd och förköp, leverans där stödet nettas mot kostnaden och licenser i Sverige, EU (ruta 39) och utanför EU (ruta 40)');

  // ================= Del 4: upplevelser =================
  const EX = B + '/upplevelser';
  await send(EX, 'form.ex-room', { name: 'Faraos grav', slots_per_week: '14' }, 'Lägg till'); await flash('Rummet Faraos grav är tillagt');
  await send(EX, 'form.ex-room', { name: 'Faraos grav', slots_per_week: '14' }, 'Lägg till'); await flash('Det finns redan ett rum som heter Faraos grav');
  const book = (vals) => send(EX, 'form.ex-book', { room_id: 'Faraos grav', players: '4', ...vals }, 'Boka');
  await book({ day: day(2), slot: '18:00', customer: 'Lag A', gross: '1000', paid_on: day(5) }); await flash('Bokningen är registrerad – moms 200,00 kr');
  await book({ day: day(2), slot: '18:00', customer: 'Lag X', gross: '1000', paid_on: day(5) }); await flash(`Faraos grav är redan bokat ${day(2)} 18:00`);
  await book({ day: day(2), slot: '25:00', customer: 'Lag X', gross: '1000' }); await flash('Ange tiden som TT:MM');
  await book({ day: day(1), slot: '19:00', customer: 'Lag B', gross: '1200', paid_on: day(3) }); await flash('Bokningen är registrerad – moms 240,00 kr');
  await book({ day: day(-3), slot: '18:00', customer: 'Lag C', gross: '1000' }); await flash('Bokningen är registrerad – moms 200,00 kr');
  const br = (c) => `tr.ex-booking-row[data-customer="${c}"]`;
  await go(EX); assert(await owner.locator(`${br('Lag C')} form.ex-play`).count() === 0, 'upplevelser: framtida pass kan inte spelas');
  assert(await homeHas('Passeradebokningarattmarkeraspeladeelleravbokade'), 'översikt: passerade bokningar');
  await send(EX, `${br('Lag A')} form.ex-play`, {}, 'Spelat'); await flash('Passet är spelat – 800,00 kr är intäktsfört');
  await send(EX, `${br('Lag B')} form.ex-cancel`, { fee: '200' }, 'Avboka'); await flash('Bokningen är avbokad – 1 000,00 kr återbetalas');
  await send(EX, 'form.ex-voucher', { gross: '1500' }, 'Sälj presentkort'); await flash('Presentkortet');
  await go(EX); const code = (await owner.locator('tr.ex-voucher-row .ex-code').first().innerText()).trim();
  assert(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(code), 'upplevelser: kod ' + code);
  await book({ day: day(-4), slot: '20:00', customer: 'Lag D', gross: '1000', code }); await flash('Bokningen är registrerad med presentkort');
  await book({ day: day(-6), slot: '20:00', customer: 'Lag F', gross: '100', code, paid_on: day(1) }); await flash('Presentkortet såldes');
  await book({ day: day(-5), slot: '20:00', customer: 'Lag E', gross: '600', code }); await flash('Presentkortet har 500,00 kr kvar');
  await send(EX, `${br('Lag D')} form.ex-cancel`, { fee: '100' }, 'Avboka'); await flash('Presentkortsbokningar avbokas utan avgift');
  await send(EX, `${br('Lag D')} form.ex-cancel`, {}, 'Avboka'); await flash('Bokningen är avbokad');
  await go(EX); assert(await val(`tr.ex-voucher-row[data-code="${code}"] .ex-left`) === '1500,00', 'upplevelser: kortet återställt');
  await send(EX, 'form.ex-voucher', { gross: '500', sold_on: day(370) }, 'Sälj presentkort'); await flash('Presentkortet');
  await send(EX, 'tr.ex-voucher-row[data-overdue="1"] form.ex-expire', {}, 'Avsluta'); await flash('Presentkortet har gått ut – 400,00 kr är intäktsfört');
  await send(EX, 'form.ex-pack', { customer: 'Företaget AB', activity: '5000', food: '1120' }, 'Fakturera'); await flash('Företagspaketet är fakturerat – moms 1 120,00 kr');
  log('Del 4: upplevelser – förbetalda bokningar per pass utan dubbelbokning, spelat och avbokat med avgift, presentkort som används, återställs och går ut, företagspaket 25/12 %');

  // ================= Del 5: kennel =================
  const KN = B + '/kennel';
  await send(KN, 'form.kn-dog', { name: 'Bella', gross: '6000', rate: '0', acquired_on: day(DOM + 40) }, 'Bokför köp'); await flash('Avelsdjuret är bokfört – 6 000,00 kr');
  await send(KN, 'form.kn-dog', { name: 'Bella', gross: '6000', rate: '0' }, 'Bokför köp'); await flash('Det finns redan ett avelsdjur som heter Bella');
  assert(await homeHas('Avelsdjurmedavskrivningattbokföra'), 'översikt: avskrivning');
  await send(KN, 'form.kn-dep', { month: prevM }, 'Skriv av'); await flash('Avskrivningen är bokförd – 200,00 kr');
  await go(KN); assert(await val('tr.kn-dog-row[data-name="Bella"] .kn-book') === '5800,00', 'kennel: bokfört värde');
  await send(KN, 'form.kn-litter', { name: 'A-kullen', mother: 'Bella', born_on: day(60), puppies: '3' }, 'Registrera'); await flash('Kullen A-kullen är registrerad');
  const ko = 'div.kn-open[data-name="A-kullen"]';
  await send(KN, `${ko} form.kn-cost`, { what: 'Täckavgift', gross: '6000', rate: '0' }, 'Bokför kostnad'); await flash('Kostnaden är bokförd på kullen – 6 000,00 kr exkl. moms');
  await send(KN, `${ko} form.kn-cost`, { what: 'Veterinär', gross: '3750', rate: '25' }, 'Bokför kostnad'); await flash('Kostnaden är bokförd på kullen – 3 000,00 kr exkl. moms');
  const dep = (buyer) => send(KN, `${ko} form.kn-deposit`, { buyer, gross: '2500' }, 'Bokför handpenning');
  for (const b of ['Familjen Ek', 'Familjen Ås', 'Familjen Öst']) { await dep(b); await flash('Handpenningen är bokförd – moms 500,00 kr'); }
  await dep('Familjen Fyra'); await flash('Alla valpar i A-kullen är sålda eller reserverade');
  await send(KN, 'tr.kn-deposit-row[data-buyer="Familjen Öst"] form.kn-refund', {}, 'Återbetala'); await flash('Handpenningen är återbetald – 2 500,00 kr');
  const sell = (vals) => send(KN, `${ko} form.kn-sell`, vals, 'Sälj valp');
  await sell({ deposit_id: 'Familjen Ek', price: '15000' }); await flash('Valpen är såld – moms 3 000,00 kr, uppfödningskostnad 3 000,00 kr');
  await sell({ buyer: 'Familjen Berg', price: '15000' }); await flash('Valpen är såld – moms 3 000,00 kr');
  await sell({ buyer: 'Familjen Y', price: '15000' }); await flash('Återstående valpar i A-kullen är reserverade – välj handpenningen');
  await sell({ deposit_id: 'Familjen Ås', price: '2000' }); await flash('Priset är lägre än handpenningen');
  await sell({ deposit_id: 'Familjen Ås', price: '15000' }); await flash('uppfödningskostnad 3 000,00 kr');
  const lr = 'tr.kn-litter-row[data-name="A-kullen"]';
  await go(KN); assert(await val(`${lr} .kn-result`) === '27000,00' && await val(`${lr} .kn-sold`) === '3' && await owner.locator(ko).count() === 0, 'kennel: kull ' + await val(`${lr} .kn-result`));
  await send(KN, 'tr.kn-dog-row[data-name="Bella"] form.kn-retire', { price: '2500', date: day(DOM + 35) }, 'Sälj eller utrangera'); await flash('Avskrivning är bokförd efter');
  await send(KN, 'tr.kn-dog-row[data-name="Bella"] form.kn-retire', { price: '2500' }, 'Sälj eller utrangera'); await flash('Avelsdjuret är avyttrat – förlust 3 800,00 kr');
  log('Del 5: kennel – avelsdjur med avskrivning och förlust vid försäljning, kostnader per kull, handpenningar som räknas av eller återbetalas och resultat per kull');

  // ================= Del 6: momsrutor =================
  await go(`${B}/rapporter/moms?from=${MONTHSTR}-01&to=${TODAY}`);
  await owner.locator('details.vat-sales summary').click();
  const vb = async (a) => nb(await owner.locator(`tr.vat-sale[data-account="${a}"] .vat-sale-box`).innerText());
  for (const [a, b] of [[3248, '05'], [3249, '05'], [3250, '05'], [3251, '05'], [3252, '05'], [3253, 'Utanför'], [3254, '05'], [3255, '39'], [3256, '40'], [3258, '05'], [3259, '05'], [3260, '05']]) assert(await vb(a) === b, `moms: konto ${a} i ruta ${await vb(a)}`);
  const boxAmt = async (b) => nb(await owner.locator('tr', { has: owner.locator(`td:text-is("${b}")`) }).first().locator('td.num').innerText());
  assert(await boxAmt('39') === '2000' && await boxAmt('40') === '3000', 'moms: ruta 39 ' + await boxAmt('39') + ' ruta 40 ' + await boxAmt('40'));
  log('Del 6: momsdeklarationen – filmlicenser till EU i ruta 39 och utanför EU i ruta 40, upphovsrätt utan moms utanför och branschkontona i ruta 05');

  await go(B);
  const home = nb(await owner.locator('body').innerText());
  for (const s of ['Månadermeddrivmedelattavräknamedoljebolaget', 'Gagesomintebetalatspå30dagar', 'Filmproduktionerförsenademotplaneradleverans', 'Passeradebokningarattmarkeraspeladeelleravbokade', 'Avelsdjurmedavskrivningattbokföra']) assert(!home.includes(s), 'översikt kvar: ' + s);

  await browser.close(); mailServer.close(); viesServer.close();
  console.log('Omgång 72: alla steg gick igenom');
})().catch((e) => { console.error(e); process.exit(1); });
