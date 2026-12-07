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

  const B = await newCompany('Bank 64 AB', '560864000');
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
  const send = async (url, sel, vals, label, hidden = {}) => { await go(url); const f = owner.locator(sel).first(); await put(f, vals); for (const [k, v] of Object.entries(hidden)) await setHidden(f.locator(`[name=${k}]`), v); await submit(f, label); };
  const P1 = pnr('19800101', false), P2 = pnr('19750505', true);

  // ================= Del 1: flyttfirma =================
  const MV = B + '/flyttfirma';
  const job = (vals) => send(MV, 'form.mv-new', vals, 'Spara uppdrag');
  await job({ customer: 'Fel', kind: 'private', pnr: 'abc', pricing: 'fixed', fixed: '1000', move_date: TODAY }); await flash('Ange köparens personnummer med tolv siffror');
  await job({ customer: 'Familjen Ek', kind: 'private', pnr: P1, pricing: 'fixed', fixed: '10000', material: '1000', travel: '500', move_date: TODAY }); await flash('Flyttuppdraget är registrerat som nummer');
  await job({ customer: 'Kontoret AB', kind: 'business', pricing: 'hourly', hours: '8', rate: '500', move_date: TODAY }); await flash('Flyttuppdraget är registrerat som nummer');
  await job({ customer: 'Familjen Ek stor', kind: 'private', pnr: P1, pricing: 'fixed', fixed: '100000', move_date: TODAY }); await flash('Flyttuppdraget är registrerat som nummer');
  const mvInvoice = async (c) => { await go(MV); await owner.locator(`tr.mv-job[data-customer="${c}"] button:has-text("Fakturera")`).click(); await owner.waitForURL(/ok=|error=/); };
  await mvInvoice('Familjen Ek'); await flash('Flytten är fakturerad – 14 375,00 kr, varav RUT 6 250,00 kr från Skatteverket och 8 125,00 kr att betala för kunden');
  await mvInvoice('Kontoret AB'); await flash('Flytten är fakturerad – 5 000,00 kr');
  await mvInvoice('Familjen Ek stor'); await flash('varav RUT 62 500,00 kr');
  await go(MV);
  assert(await val('tr.mv-job[data-customer="Kontoret AB"] .mv-rut') === '0,00', 'flytt: inget RUT för företag');
  const store = (vals) => send(MV, 'form.mv-storage', vals, 'Lägg till förråd');
  await store({ customer: 'Familjen Ek', unit: 'F12', monthly: '1250', start_on: TODAY }); await flash('Magasineringen är registrerad');
  await store({ customer: 'Gamla Kunden', unit: 'F3', monthly: '1000', start_on: day(60) }); await flash('Magasineringen är registrerad');
  const old = day(35);
  await send(MV, 'form.mv-period', { period: old.slice(0, 7) }, 'Fakturera magasinering', { date: old }); await flash('1 magasineringsfakturor på totalt 1 000,00 kr är skapade');
  await send(MV, 'form.mv-period', { period: MONTHSTR }, 'Fakturera magasinering'); await flash('2 magasineringsfakturor på totalt 2 250,00 kr är skapade');
  await send(MV, 'form.mv-period', { period: MONTHSTR }, 'Fakturera magasinering'); await flash('Inga förråd att fakturera för månaden');
  await go(MV);
  assert(nb(await owner.locator(`tr.mv-sinv[data-customer="Gamla Kunden"]:has-text("${old.slice(0, 7)}")`).innerText()).includes('Obetald'), 'flytt: obetald magasinering');
  await send(MV, 'tr.mv-sinv[data-customer="Familjen Ek"] form', {}, 'Betald'); await flash('Betalningen på 1 250,00 kr är bokförd');
  await send(MV, 'form.mv-damage', { description: 'Repad byrå', reserve: '5000', day: TODAY }, 'Avsätt'); await flash('Avsättningen för flyttskadan på 5 000,00 kr är bokförd');
  await send(MV, 'form.mv-settle', { paid: '6000', insurance: '4000' }, 'Reglera'); await flash('Skadan är reglerad – kostnaden minskar med 3 000,00 kr');
  await go(MV);
  assert(nb(await owner.locator('tr.mv-dmg').first().innerText()).includes('Reglerad'), 'flytt: reglerad skada');
  log('Del 1: flyttfirma – RUT bara på arbetet, fast pris och löpande räkning, magasinering med obetald-varning, flyttskada avsatt och reglerad mot försäkring');

  // ================= Del 2: trädgård =================
  const GD = B + '/tradgard';
  const gjob = (vals) => send(GD, 'form.gd-job', vals, 'Fakturera');
  await gjob({ customer: 'Familjen Ek', kind: 'private', pnr: P1, labour: '20000', plants: '2000', day: TODAY }); await flash('Trädgårdsarbetet är fakturerat – 27 500,00 kr, varav RUT 6 250,00 kr');
  await gjob({ customer: 'Villa Lund', kind: 'private', pnr: P2, labour: '4000', plants: '2000', day: TODAY }); await flash('Trädgårdsarbetet är fakturerat – 7 500,00 kr, varav RUT 2 500,00 kr');
  await go(GD);
  assert(await val('tr.gd-jobrow[data-customer="Familjen Ek"] .gd-rut') === '6250,00', 'trädgård: RUT begränsad av gemensamt tak');
  const contract = (vals) => send(GD, 'form.gd-contract', vals, 'Fakturera avtal');
  await contract({ customer: 'BRF Snön', season: String(YEAR - 1), gross: '25000', invoiced_on: TODAY }); await flash('Snöröjningsavtalet är fakturerat – 20 000,00 kr exkl. moms');
  await contract({ customer: 'BRF Snön', season: String(YEAR - 1), gross: '25000', invoiced_on: TODAY }); await flash('Kunden har redan ett avtal för säsongen');
  await go(GD);
  await owner.locator(`tr.gd-season[data-season="${YEAR - 1}"] button:has-text("Intäktsför ${YEAR - 1}-11")`).click(); await owner.waitForURL(/ok=|error=/);
  await flash(`Snöröjning ${YEAR - 1}-11 är intäktsförd med 4 000,00 kr`);
  await go(GD);
  assert(await val(`tr.gd-season[data-season="${YEAR - 1}"] .gd-left`) === '16000,00', 'trädgård: kvar att intäktsföra');
  await send(GD, 'tr.gd-crow[data-customer="BRF Snön"] form.gd-callout', { description: 'Extra plogning', gross: '625' }, 'Fakturera utryckning'); await flash('Utryckningen på 625,00 kr är fakturerad');
  const cur = Number(MM) <= 3 ? YEAR - 1 : YEAR, inWindow = TODAY >= `${cur}-10-18` && TODAY <= `${cur + 1}-03-31`;
  await contract({ customer: 'Plog AB', season: String(cur), gross: '12500', invoiced_on: day(10), due_on: day(2) }); await flash('Snöröjningsavtalet är fakturerat – 10 000,00 kr exkl. moms');
  await go(GD);
  assert(nb(await owner.locator('tr.gd-crow[data-customer="Plog AB"]').innerText()).includes('Obetaldinförellerundersäsongen') === inWindow, 'trädgård: varning för obetalt avtal');
  assert(nb(await owner.locator('tr.gd-crow[data-customer="BRF Snön"]').innerText()).includes('1st,625,00kr'), 'trädgård: utryckning');
  await send(GD, 'tr.gd-crow[data-customer="BRF Snön"] form:has(button:text-is("Betald"))', {}, 'Betald'); await flash('Betalningen på 25 000,00 kr är bokförd');
  log('Del 2: trädgård – RUT på arbetet med gemensamt tak över modulerna, snöröjningsavtal i förskott intäktsfört per säsongsmånad, extra utryckning och varning för obetalt avtal');

  // ================= Del 3: buss =================
  const BU = B + '/buss';
  await send(BU, 'form.bu-vehicle', { reg: 'ABC 123', name: 'Turistbuss' }, 'Lägg till buss'); await flash('Bussen ABC123 är tillagd');
  await send(BU, 'form.bu-vehicle', { reg: 'abc123' }, 'Lägg till buss'); await flash('Bussen finns redan');
  const trip = (vals) => send(BU, 'form.bu-trip', vals, 'Registrera resa');
  await trip({ customer: 'Skolan', day: TODAY, km: '250', driver_hours: '10', net: '10000' }); await flash('föraren arbetade mer än 9 timmar');
  await trip({ customer: 'Föreningen', day: day(20), km: '100', driver_hours: '5', net: '5000' }); await flash('Resan är registrerad');
  await go(BU);
  assert(await owner.locator('tr.bu-triprow[data-customer="Skolan"] .bu-over').count() === 1 && await owner.locator('tr.bu-triprow[data-customer="Föreningen"] .bu-late').count() === 1, 'buss: varningar');
  await owner.locator('tr.bu-triprow[data-customer="Skolan"] button:has-text("Fakturera")').click(); await owner.waitForURL(/ok=|error=/);
  await flash('Resan är fakturerad – 10 600,00 kr inkl. 6 % moms');
  await send(BU, 'form.bu-cost', { kind: 'fuel', gross: '1250', day: TODAY }, 'Bokför kostnad'); await flash('Kostnaden på 1 000,00 kr exkl. moms är bokförd på bussen');
  await go(BU);
  assert(await val('tr.bu-veh[data-reg="ABC123"] .bu-result') === '9000,00', 'buss: resultat per buss ' + await val('tr.bu-veh[data-reg="ABC123"] .bu-result'));
  await send(BU, 'form.bu-contract', { customer: 'Region Väst', base: '100000', base_index: '300' }, 'Spara avtal'); await flash('Trafikavtalet är registrerat');
  await send(BU, '.bu-c[data-customer="Region Väst"] form.bu-cinv', { period: MONTHSTR, index_value: '315' }, 'Fakturera månaden'); await flash('Avtalstrafiken är fakturerad – 105 000,00 kr exkl. moms');
  await send(BU, '.bu-c[data-customer="Region Väst"] form.bu-cinv', { period: MONTHSTR, index_value: '316' }, 'Fakturera månaden'); await flash('Månaden är redan fakturerad');
  log('Del 3: buss – beställningsresa med 6 % moms och varning över 9 förartimmar, ofakturerad resa, kostnad och resultat per buss, indexreglerad avtalstrafik');

  // ================= Del 4: spelstudio =================
  const GS = B + '/spelstudio';
  await go(GS);
  assert(nb(await owner.locator('body').innerText()).includes('BolagettillämparK2'), 'spelstudio: K2-spärr');
  await send(GS, 'form.gs-game', { title: 'Rymdspelet', life_months: '3' }, 'Skapa projekt'); await flash('Spelprojektet är skapat');
  await go(GS);
  assert(await owner.locator('form.gs-cap').count() === 0, 'spelstudio: ingen aktivering i K2');
  await owner.goto(B + '/bokslut');
  await owner.locator(`tr:has-text("${YEAR}-01-01") a:has-text("Öppna")`).click();
  await owner.waitForURL(/\/bokslut\/\d+$/);
  const FY = owner.url().replace(/.*\/bokslut\//, '');
  await owner.goto(`${B}/bokslut/${FY}/k3`);
  await owner.click('button:has-text("Byt till K3")');
  await owner.locator('.flash.error, .flash:has-text("Bekräfta")').first().waitFor();
  await owner.check('input[name=confirm]');
  await owner.click('button:has-text("Byt till K3")');
  await owner.locator('text=Bolaget tillämpar nu K3').waitFor();
  const g = '.gs-g[data-title="Rymdspelet"]';
  await send(GS, `${g} form.gs-cap`, { description: 'Löner', amount: '30000', day: `${prev}-05` }, 'Aktivera'); await flash('30 000,00 kr är aktiverat som balanserad utgift och lika mycket är fört till fond för utvecklingsutgifter');
  await send(GS, `${g} form.gs-release`, { released_on: `${prev}-03` }, 'Släpp spelet'); await flash('Releasedatum före sista aktiveringen');
  await send(GS, `${g} form.gs-release`, { released_on: `${prev}-20` }, 'Släpp spelet'); await flash('Rymdspelet är släppt');
  await send(GS, 'form.gs-amort', { month: MONTHSTR }, 'Skriv av månaden'); await flash('Månaden är inte slut än');
  await send(GS, 'form.gs-amort', { month: prev }, 'Skriv av månaden'); await flash('Avskrivning på 10 000,00 kr är bokförd för 1 spel');
  await send(GS, 'form.gs-amort', { month: prev }, 'Skriv av månaden'); await flash('Inget att skriva av för månaden');
  await go(GS);
  assert(await val(`${g} .gs-book`) === '20000,00' && await owner.locator(`${g} form.gs-cap`).count() === 0, 'spelstudio: bokfört värde efter release');
  await send(GS, 'form.gs-payout', { platform: 'Steam', game_id: 'Rymdspelet', currency: 'USD', foreign_amount: '1000', rate: '', day: TODAY }, 'Bokför utbetalning'); await flash('Ange växelkursen vid utbetalningen');
  await send(GS, 'form.gs-payout', { platform: 'Steam', game_id: 'Rymdspelet', currency: 'USD', foreign_amount: '1000', rate: '10,5', day: TODAY }, 'Bokför utbetalning'); await flash('Utbetalningen är bokförd med 10 500,00 kr');
  log('Del 4: spelstudio – aktivering spärrad i K2, efter byte till K3 aktiveras utgifterna med fond för utvecklingsutgifter, avskrivning från release och plattformsutbetalning i USD');

  // ================= Del 5: tatuering =================
  const TT = B + '/tatuering';
  const book = (vals) => send(TT, 'form.tt-book', vals, 'Boka');
  await book({ customer: 'Anna', artist: 'Kim', session_on: day(-14), deposit: '1000', paid_on: TODAY }); await flash('Bokningen är sparad och handpenningen på 1 000,00 kr är bokförd med moms');
  await book({ customer: 'Bo', artist: 'Kim', session_on: TODAY, deposit: '500', paid_on: TODAY }); await flash('handpenningen på 500,00 kr');
  await book({ customer: 'Gammal', artist: 'Kim', session_on: day(-10), deposit: '800', paid_on: day(95) }); await flash('handpenningen på 800,00 kr');
  const row = (c) => `tr.tt-row[data-customer="${c}"]`;
  await send(TT, `${row('Anna')} form.tt-noshow`, {}, 'Uteblev'); await flash('Sessionen har inte varit än');
  await send(TT, `${row('Bo')} form.tt-noshow`, {}, 'Uteblev'); await flash('Kunden uteblev – handpenningen på 500,00 kr är intäktsförd');
  await send(TT, `${row('Gammal')} form.tt-done`, { price: '500' }, 'Genomförd'); await flash('Priset är lägre än handpenningen');
  await send(TT, `${row('Anna')} form.tt-done`, { price: '5000' }, 'Genomförd'); await flash('Sessionen är bokförd – kunden betalade 4 000,00 kr efter avräknad handpenning');
  await go(TT);
  assert(await val('.tt-held') === '800,00' && await owner.locator(`${row('Gammal')} .tt-stale`).count() === 1, 'tatuering: kvarvarande handpenning och varning');
  await send(TT, 'form.tt-sale', { description: 'Salva', gross: '250', day: TODAY }, 'Bokför försäljning'); await flash('Försäljningen är bokförd, varav moms 50,00 kr');
  await go(TT);
  { const f = owner.locator('form.tt-guest'); await put(f, { name: 'Gästen Lo', orgnr: '5566778899', monthly_rent: '4000', start_on: TODAY });
    for (const k of ['fixed_hours', 'salon_prices', 'salon_checkout']) await f.locator(`[name=${k}]`).check();
    await submit(f, 'Lägg till gästartist'); }
  await flash('Gästartisten är tillagd – risk för anställning: Hög');
  await send(TT, 'form.tt-charge', { period: MONTHSTR }, 'Debitera stolhyra'); await flash('1 gästartister är debiterade, totalt 5 000,00 kr');
  await send(TT, 'form.tt-charge', { period: MONTHSTR }, 'Debitera stolhyra'); await flash('Alla aktiva gästartister är redan debiterade');
  log('Del 5: tatuering – handpenning momsad vid betalning, utebliven kund intäktsförs, session med avräknad handpenning, gammal handpenning, eftervård och gästartist med stolhyra');

  // Att göra-listan
  await go(B);
  const home = nb(await owner.locator('body').innerText());
  assert(home.includes('Magasineringsfakturorförbiförfallodagen') && home.includes('Bussresorsomintefaktureratsinom14dagar') && home.includes('Handpenningaräldreän90dagarutansession'), 'översikt: att göra');
  assert(home.includes('Obetaldasnöröjningsavtalinförellerundersäsongen') === inWindow, 'översikt: snöröjning');

  await browser.close(); mailServer.close(); viesServer.close();
  console.log('Omgång 64: alla steg gick igenom');
})().catch((e) => { console.error(e); process.exit(1); });
