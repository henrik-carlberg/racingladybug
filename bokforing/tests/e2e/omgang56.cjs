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

  const B = await newCompany('Bank 56 AB', '560856000');
  const MM = String(new Date().getMonth() + 1).padStart(2, '0');
  const TODAY = day(0), MONTHSTR = TODAY.slice(0, 7);
  // Fjolårets räkenskapsår behövs för förskott som betalas före årsskiftet
  if (new Date(Date.now() - 100 * 864e5).getFullYear() >= YEAR) {
    await owner.goto(B + '/installningar');
    await owner.fill('form:has(button:has-text("Lägg till")) input[name=start]', `${YEAR - 1}-01-01`);
    await owner.fill('form:has(button:has-text("Lägg till")) input[name=end]', `${YEAR - 1}-12-31`);
    await owner.click('form:has(input[name=end]) button:has-text("Lägg till")');
    await owner.locator('text=Räkenskapsåret är tillagt').waitFor();
  }
  const customer = async (name, prefix) => { await go(B + '/kunder'); await owner.fill('input[name=name]', name); await owner.fill('input[name=orgnr]', orgnrFor(prefix)); await owner.click('button:has-text("Spara kund")'); await owner.waitForURL(/ok=/); };

  // ================= Del 1: personaluthyrning =================
  await addEmp(B, 'Kalle', 'Konsult', pnr('19900101', false, 61));
  await customer('Kontor 56 AB', '559056000'); await customer('Bygg 56 AB', '559056100');
  const SB = B + '/bemanning';
  const assign = async (cust, rate, cost, construction) => {
    await go(SB);
    const f = owner.locator('form:has(button:has-text("Lägg till uppdrag"))');
    await f.locator('select[name=customer_id]').selectOption({ label: cust });
    await f.locator('input[name=hourly_rate]').fill(rate); await f.locator('input[name=hourly_cost]').fill(cost);
    if (construction) await f.locator('input[name=construction]').check();
    await f.locator('button:has-text("Lägg till uppdrag")').click();
  };
  await assign('Kontor 56 AB', '750', '450', false); await flash('täckningsgrad 40 %');
  await assign('Bygg 56 AB', '800', '450', true); await flash('täckningsgrad 43,8 %');
  const hours = async (cust, h) => { await go(SB); const r = owner.locator(`tr.sb-row[data-customer="${cust}"]`); await r.locator('input[name=hours]').fill(h); await r.locator('button:has-text("Rapportera")').click(); await flash('Timmarna är rapporterade'); };
  await hours('Kontor 56 AB', '100'); await hours('Bygg 56 AB', '20');
  await go(SB);
  assert(nb(await owner.locator('tr.sb-row[data-customer="Kontor 56 AB"] .sb-margin').innerText()).startsWith('30000,00'), 'bemanning: täckningsbidrag');
  const wd = (() => { const [y, m] = MONTHSTR.split('-').map(Number); let n = 0; for (let d = 1; d <= new Date(Date.UTC(y, m, 0)).getUTCDate(); d++) { const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); if (w && w !== 6) n++; } return n * 8; })();
  const util = String(Math.round(120 / wd * 1000) / 10).replace('.', ',') + ' %';
  assert((await owner.locator('tr.sb-util[data-name="Kalle Konsult"] .sb-pct').innerText()) === util, 'bemanning: beläggning ' + util);
  await owner.locator('tr.sb-invoice:has-text("Kontor 56 AB") button:has-text("Fakturera")').click(); await flash('Faktureringen 75 000,00 kr plus moms 18 750,00 kr är bokförd');
  await go(SB);
  await owner.locator('tr.sb-invoice:has-text("Bygg 56 AB") button:has-text("Fakturera")').click(); await flash('Faktureringen 16 000,00 kr är bokförd utan moms – omvänd skattskyldighet');
  await go(SB);
  assert((await owner.locator('tr.sb-row[data-customer="Bygg 56 AB"]').innerText()).includes('Fakturerad'), 'bemanning: fakturerad');
  log('Del 1: personaluthyrning – täckningsbidrag per uppdrag, beläggning, fakturering med moms och omvänd byggmoms');

  // ================= Del 2: arrende och jakträtt =================
  const LL = B + '/arrende';
  const lease = async (o) => {
    await go(LL);
    const f = owner.locator('form:has(button:text-is("Lägg till"))');
    await f.locator('select[name=direction]').selectOption(o.direction); await f.locator('select[name=kind]').selectOption(o.kind);
    await f.locator('input[name=counterparty]').fill(o.name); await f.locator('input[name=annual_fee]').fill(o.fee);
    if (o.index) await f.locator('input[name=index_base]').fill(o.index);
    await f.locator('input[name=start_on]').fill(o.start); await f.locator('input[name=end_on]').fill(o.end);
    await f.locator('button:text-is("Lägg till")').click();
  };
  await lease({ direction: 'out', kind: 'hunting', name: 'Jaktlaget Älgen', fee: '10000', start: `${YEAR}-01-01`, end: `${YEAR + 2}-12-31` }); await flash(`säg upp senast ${YEAR + 2}-09-30`);
  await lease({ direction: 'in', kind: 'farm', name: 'Gården Ek', fee: '5000', index: '400', start: `${YEAR}-01-01`, end: `${YEAR + 5}-12-31` }); await flash(`säg upp senast ${YEAR + 4}-12-31`);
  await lease({ direction: 'out', kind: 'farm', name: 'Ängen', fee: '3000', start: `${YEAR}-01-01`, end: iso(new Date(Date.now() + 395 * 864e5)) }); await flash('Avtalet är tillagt');
  await go(LL);
  const jr = owner.locator('tr.ll-row[data-name="Jaktlaget Älgen"]');
  await jr.locator('input[name=year]').fill(String(YEAR));
  await jr.locator('button:has-text("Bokför år")').click(); await flash('Årsavgiften 10 000,00 kr plus moms 2 500,00 kr är bokförd');
  await go(LL);
  const ek = owner.locator('tr.ll-row[data-name="Gården Ek"]');
  await ek.locator('button:has-text("Bokför år")').click(); await flash('Ange årets index');
  await go(LL);
  await ek.locator('input[name=index_value]').fill('410'); await ek.locator('input[name=paid_on]').fill(`${YEAR - 1}-12-15`);
  await ek.locator('button:has-text("Bokför år")').click(); await flash('Årsavgiften 5 125,00 kr utan moms är bokförd som förskott');
  await go(LL);
  await ek.locator(`button:has-text("Periodisera förskott ${YEAR}")`).click(); await flash('Förskottet 5 125,00 kr är periodiserat');
  await go(LL);
  assert((await ek.locator(`.ll-year[data-year="${YEAR}"]`).innerText()).includes('periodiserat'), 'arrende: periodiserat');
  assert((await owner.locator('tr.ll-row[data-name="Ängen"]').getAttribute('data-notice')) === '1', 'arrende: uppsägning snart');
  log('Del 2: arrende och jakträtt – moms på jakträtt, indexuppräkning, förskott som periodiseras och uppsägningstid för jordbruksarrende');

  // ================= Del 3: tävlingar och priser =================
  const CT = B + '/tavlingar';
  const contest = async (name, audience, skill, purchase) => {
    await go(CT);
    const f = owner.locator('form:has(button:text-is("Lägg till"))');
    await f.locator('input[name=name]').fill(name); await f.locator('select[name=audience]').selectOption(audience); await f.locator('input[name=ends_on]').fill(iso(new Date(Date.now() + 30 * 864e5)));
    if (skill) await f.locator('input[name=skill]').check();
    if (purchase) await f.locator('input[name=purchase_required]').check();
    await f.locator('button:text-is("Lägg till")').click();
  };
  await contest('Sommartävling', 'customers', false, true); await flash('lotteri med köpkrav – kräver licens');
  await contest('Personalquiz', 'employees', true, false); await flash('tävling – skicklighet avgör');
  const anna = pnr('19800505', true, 62).replace('-', '');
  const prize = async (c, o) => {
    await go(CT);
    const f = owner.locator(`.ct-contest[data-name="${c}"] form:has(button:has-text("Lägg till pris"))`);
    if (o.winner) { await f.locator('input[name=winner]').fill(o.winner); await f.locator('input[name=pnr]').fill(o.pnr); }
    await f.locator('input[name=description]').fill(o.desc); await f.locator('input[name=value]').fill(o.value);
    await f.locator('button:has-text("Lägg till pris")').click();
  };
  await prize('Sommartävling', { winner: 'Anna Andersson', pnr: anna, desc: 'Presentkort', value: '600' }); await flash('Priset är registrerat');
  await prize('Sommartävling', { winner: 'Anna Andersson', pnr: anna, desc: 'Hörlurar', value: '500' }); await flash('årets priser till vinnaren är 1 100,00 kr');
  await prize('Personalquiz', { desc: 'Biobiljetter', value: '300' }); await flash('förmån för den anställda');
  await go(CT);
  assert((await owner.locator('.ct-contest[data-name="Sommartävling"]').getAttribute('data-status')) === 'license', 'tävling: licens');
  assert((await owner.locator('.ct-contest[data-name="Sommartävling"] button:has-text("Redovisat i AGI")').count()) === 2, 'tävling: båda priserna ska redovisas');
  await owner.locator('.ct-contest[data-name="Personalquiz"] button:has-text("Med i lönen")').click(); await flash('Priset är markerat som redovisat');
  log('Del 3: tävlingar och priser – lotteri eller tävling, priser till kunder över 1 000 kr per år och förmån till anställda');

  // ================= Del 4: bilhandel =================
  const CD = B + '/bilhandel';
  const buy = async (regno, scheme, purchase, d = TODAY) => {
    await go(CD);
    const f = owner.locator('form:has(button:text-is("Köp in"))');
    await f.locator('input[name=regno]').fill(regno); await f.locator('input[name=model]').fill('Volvo V60'); await f.locator('select[name=scheme]').selectOption(scheme);
    await f.locator('input[name=purchase]').fill(purchase); await f.locator('input[name=bought_on]').fill(d);
    await f.locator('button:text-is("Köp in")').click();
  };
  await buy('ABC123', 'vmb', '100000'); await flash('VMB-bilen är inköpt utan moms');
  await buy('ABC123', 'vmb', '100000'); await flash('Bilen finns redan i lager');
  await buy('XYZ789', 'vat', '80000'); await flash('ingående moms 20 000,00 kr');
  await buy('OLD111', 'vmb', '50000', day(95)); await flash('VMB-bilen är inköpt utan moms');
  await go(CD);
  const abc = owner.locator('tr.cd-car[data-regno="ABC123"]');
  await abc.locator('summary').click();
  await abc.locator('input[name=description]').fill('Däck'); await abc.locator('input[name=net]').fill('8000'); await abc.locator('input[name=vat]').fill('2000');
  await abc.locator('button:has-text("Bokför kostnad")').click(); await flash('Kostnaden är bokförd');
  const sell = async (regno, price) => { await go(CD); const r = owner.locator(`tr.cd-car[data-regno="${regno}"]`); await r.locator('input[name=buyer]').fill('Bertil Bilköpare'); await r.locator('input[name=price]').fill(price); await r.locator('button:has-text("Sälj")').click(); };
  await sell('ABC123', '125000'); await flash('moms 5 000,00 kr på marginalen 25 000,00 kr, resultat 12 000,00 kr');
  await sell('XYZ789', '125000'); await flash('moms 25 000,00 kr, resultat 20 000,00 kr');
  await go(CD);
  assert((await owner.locator('tr.cd-car[data-regno="OLD111"]').getAttribute('data-long')) === '1' && (await owner.locator('.cd-stock').innerText()) === '1', 'bilhandel: långliggare');
  log('Del 4: bilhandel – VMB-bil med moms på marginalen, momsbil med moms på hela priset, kostnader per bil och långliggare');

  // ================= Del 5: vård och tandvård =================
  const HC = B + '/vard';
  const treatment = async (name, cat, price) => {
    await go(HC);
    const f = owner.locator('form:has(button:has-text("Lägg till behandling"))');
    await f.locator('input[name=name]').fill(name); await f.locator('select[name=category]').selectOption(cat); await f.locator('input[name=price]').fill(price);
    await f.locator('button:has-text("Lägg till behandling")').click();
  };
  await treatment('Rotfyllning', 'dental', '1500'); await flash('Behandlingen är tillagd');
  await treatment('Tandblekning', 'aesthetic', '3000'); await flash('Behandlingen är tillagd');
  await treatment('Botox mot migrän', 'medical', '4000'); await flash('OBS: namnet tyder på en estetisk behandling');
  const sale = async (t, payer, amount = '') => {
    await go(HC);
    const f = owner.locator('form:has(button:text-is("Bokför"))');
    await f.locator('select[name=treatment_id]').selectOption({ label: t }); await f.locator('select[name=payer]').selectOption(payer); await f.locator('input[name=amount]').fill(amount);
    await f.locator('button:text-is("Bokför")').click();
  };
  await sale('Rotfyllning', 'patient'); await flash('Försäljningen är bokförd utan moms');
  await sale('Rotfyllning', 'region', '4500'); await flash('Försäljningen är bokförd utan moms');
  await sale('Tandblekning', 'patient'); await flash('utgående moms 600,00 kr');
  await sale('Tandblekning', 'region'); await flash('Regionen ersätter bara vård med medicinskt syfte');
  await go(HC);
  assert((await owner.locator('.hc-share').innerText()) === '29 %', 'vård: avdragsandel ' + (await owner.locator('.hc-share').innerText()));
  assert((await owner.locator('tr.hc-treatment[data-name="Botox mot migrän"]').getAttribute('data-suspicious')) === '1', 'vård: varning');
  await owner.fill('input[name=common_vat]', '1000');
  await owner.click('button:has-text("Bokför jämkning")'); await flash('avdragsandel 29 %, ej avdragsgill moms 710,00 kr');
  await go(HC);
  await owner.fill('input[name=common_vat]', '1000');
  await owner.click('button:has-text("Uppdatera jämkning")'); await flash('redan bokförd med samma underlag');
  log('Del 5: vård och tandvård – momsfri vård och ersättning från regionen, estetik med moms, varning vid felklassning och jämkning av avdragsandelen');

  await browser.close(); mailServer.close(); viesServer.close();
  console.log('Omgång 56: alla steg gick igenom');
})().catch((e) => { console.error(e); process.exit(1); });
