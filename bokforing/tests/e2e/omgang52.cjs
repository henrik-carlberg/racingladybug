// E2E omgång 52: ändring av aktiekapital, grön teknik, arbetsrum, vinstandelsstiftelse, plattformsrapportering (DAC7)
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

  // ================= Del 1: ändring av aktiekapital =================
  const B = await newCompany('Kapital 52 AB', '560852000');
  await go(B + '/aktiebok');
  await owner.fill('input[name=share_capital]', '25000');
  await owner.fill('input[name=date]', `${YEAR}-01-01`);
  await owner.fill('input[name=name_0]', 'Ägare Testsson'); await owner.fill('input[name=id_0]', '19800101-0019'); await owner.fill('input[name=shares_0]', '600');
  await owner.fill('input[name=name_1]', 'Bo Delägare'); await owner.fill('input[name=id_1]', '19770303-0408'); await owner.fill('input[name=shares_1]', '400');
  await owner.click('button:has-text("Lägg upp aktieboken")');
  await flash('Aktieboken är upplagd');
  await voucher(B, 'Balanserad vinst', [[1930, 100000], [2091, -100000]]);
  const KC = B + '/aktiebok/kapitalandring';
  const decide = async (fields, selects = {}) => {
    await go(KC);
    const f = owner.locator('form:has(button:has-text("Registrera beslutet"))');
    for (const [k, v] of Object.entries(selects)) await f.locator(`select[name=${k}]`).selectOption(v);
    for (const [k, v] of Object.entries(fields)) await f.locator(`input[name=${k}]`).fill(v);
    await f.locator('button:has-text("Registrera beslutet")').click();
  };
  // För stor fondemission
  await decide({ amount: '150000', new_shares: '1000' }, { kind: 'bonus', source_account: '2091' });
  await flash('fria egna kapitalet räcker inte');
  await decide({ amount: '50000', new_shares: '1000' }, { kind: 'bonus', source_account: '2091' });
  await flash('Beslutet är registrerat');
  const bonus = owner.locator('tr.cc-row[data-kind=bonus]');
  assert(!(await bonus.locator('button:has-text("Bokför registreringen")').count()), 'kapital: registrering före checklistan');
  await bonus.locator('input[name=minutes_done]').check();
  await bonus.locator('input[name=filed_on]').fill(day(0));
  await post(bonus.locator('button:has-text("Spara")'));
  await go(KC);
  await post(bonus.locator('button:has-text("Bokför registreringen")'));
  await go(KC);
  assert((await bonus.getAttribute('data-status')) === 'registered', 'kapital: fondemission ej registrerad ' + (await text(owner)).slice(0, 800));
  assert(num(await owner.locator('.cc-capital').innerText()) === 75000 && num(await owner.locator('.cc-shares').innerText()) === 2000, 'kapital: efter fondemission ' + (await text(owner)).slice(0, 800));
  await go(B + '/aktiebok');
  t = nb(await text(owner));
  assert(/ÄgareTestsson.*1200/.test(t) && /BoDelägare.*800/.test(t) && t.includes('Fondemissionregistrerad'), 'kapital: aktiebok efter fondemission ' + t.slice(0, 1500));
  // Minskning under 25 000 kr nekas
  await decide({ amount: '60000' }, { kind: 'reduction', purpose: 'repayment' });
  await flash('inte bli lägre än 25 000 kr');
  // Apportemission: 1000 aktier × kvotvärde 37,50 = 37 500 kr, egendom värd 50 000 kr → 12 500 kr till överkursfond
  await decide({ amount: '37500', new_shares: '1000', holder_name: 'Apport Invest AB', holder_id: '5566778899', asset_text: 'Maskin', asset_account: '1220', asset_value: '50000' }, { kind: 'in_kind' });
  await flash('Beslutet är registrerat');
  const ik = owner.locator('tr.cc-row[data-kind=in_kind]');
  assert((await ik.innerText()).includes('K 2097 12') , 'kapital: överkursfond i förhandsbokföringen ' + (await ik.innerText()));
  await ik.locator('input[name=minutes_done]').check(); await ik.locator('input[name=filed_on]').fill(day(0));
  await post(ik.locator('button:has-text("Spara")'));
  await go(KC); await post(ik.locator('button:has-text("Bokför registreringen")')); await go(KC);
  assert(num(await owner.locator('.cc-capital').innerText()) === 112500 && num(await owner.locator('.cc-shares').innerText()) === 3000, 'kapital: efter apport ' + (await text(owner)).slice(0, 800));
  await go(B + '/aktiebok');
  assert(/ApportInvestAB.*2001–3000/.test(nb(await text(owner))), 'kapital: apportaktier i aktieboken');
  log('Del 1: ändring av aktiekapital – fondemission pro rata efter checklista, spärr mot för lite fritt kapital och under 25 000 kr, apportemission med överkursfond');

  // ================= Del 2: grön teknik =================
  await go(B + '/kunder'); await owner.fill('input[name=name]', 'Villaägare Grön'); await owner.click('button:has-text("Spara kund")'); await owner.waitForURL(/ok=/);
  await invoice(B, 'Villaägare Grön', 80000);
  await invoice(B, 'Villaägare Grön', 8000);
  const GT = B + '/fakturor/gron-teknik';
  const buyer = pnr('19811218', false).replace('-', '');
  const green = async (invoiceLabelRe, cost) => {
    await go(GT);
    const f = owner.locator('form:has(button:has-text("Registrera och bokför avdraget"))');
    const opts = await f.locator('select[name=invoice_id] option').allInnerTexts();
    const opt = opts.find((o) => invoiceLabelRe.test(nb(o)));
    assert(opt, 'grön: faktura saknas ' + JSON.stringify(opts));
    await f.locator('select[name=invoice_id]').selectOption({ label: opt });
    await f.locator('select[name=category]').selectOption('storage');
    await f.locator('input[name=installed_on]').fill(day(1));
    await f.locator('input[name=buyer_name]').fill('Greta Grön'); await f.locator('input[name=buyer_pnr]').fill(buyer);
    await f.locator('input[name=cost]').fill(cost);
    await f.locator('button:has-text("Registrera och bokför avdraget")').click();
  };
  await green(/100000,00kr/, '100000');
  await flash('Avdrag 50 000,00 kr är bokfört');
  const job = owner.locator('tr.gt-row[data-buyer="Greta Grön"]');
  assert((await job.getAttribute('data-state')) === 'unpaid' && num(await job.locator('td').nth(5).innerText()) === 50000, 'grön: kunden betalar resten ' + (await job.innerText()));
  await green(/10000,00kr/, '10000');
  await flash('redan utnyttjat årets tak');
  await post(job.locator('button:has-text("Kunden har betalat")')); await go(GT);
  assert((await job.getAttribute('data-state')) === 'to_request' && num(await owner.locator('.gt-torequest').innerText()) === 50000, 'grön: att begära');
  await post(job.locator('button:has-text("Utbetalning begärd")')); await go(GT);
  await post(job.locator('button:has-text("Bokför utbetalning")')); await go(GT);
  assert((await job.getAttribute('data-state')) === 'received' && num(await owner.locator('.gt-torequest').innerText()) === 0, 'grön: utbetald ' + (await job.innerText()));
  log('Del 2: grön teknik – 50 % för batterilagring på fakturan, årstaket per köpare, begäran och utbetalning från Skatteverket');

  // ================= Del 3: arbetsrum i bostaden =================
  const EF = await newCompany('Hemma 52', '', 'EF');
  const AR = EF + `/arbetsrum?year=${YEAR}`;
  await go(AR);
  const ho = owner.locator('form:has(input[name=hours])');
  await ho.locator('select[name=housing]').selectOption('rented'); await ho.locator('input[name=hours]').fill('900');
  await post(ho.locator('button:has-text("Spara")')); await go(AR);
  assert(num(await owner.locator('.ho-amount').innerText()) === 4000, 'arbetsrum: schablon hyresrätt ' + (await text(owner)).slice(0, 800));
  await ho.locator('input[name=hours]').fill('500');
  await post(ho.locator('button:has-text("Spara")')); await go(AR);
  assert(num(await owner.locator('.ho-amount').innerText()) === 0 && (await owner.locator('.ho-reason').innerText()).includes('800'), 'arbetsrum: under 800 timmar');
  await ho.locator('input[name=dedicated]').check(); await ho.locator('input[name=room_area]').fill('10'); await ho.locator('input[name=total_area]').fill('80');
  await post(ho.locator('button:has-text("Spara")')); await go(AR);
  await owner.fill('input[name=description]', 'Hyra'); await owner.fill('form:has(input[name=description]) input[name=amount]', '120000');
  await post(owner.locator('form:has(input[name=description]) button')); await go(AR);
  assert(num(await owner.locator('.ho-amount').innerText()) === 15000, 'arbetsrum: ytandel ' + (await text(owner)).slice(0, 800));
  await owner.fill('form:has(button:has-text("som lokalkostnad")) input[name=date]', day(1));
  await post(owner.locator('button:has-text("som lokalkostnad")')); await go(AR);
  assert((await owner.locator('text=Bokfört').count()) && (await ho.locator('input[name=hours]').isDisabled()), 'arbetsrum: bokfört och låst ' + (await text(owner)).slice(0, 800));
  log('Del 3: arbetsrum – schablon 4 000 kr efter 800 timmar, särskilt rum med ytandel av bostadskostnaden bokfört mot egen insättning');

  // ================= Del 4: vinstandelsstiftelse =================
  await addEmp(B, 'Vera', 'Vinst', pnr('19900101', true, 21));
  await addEmp(B, 'Ville', 'Vinst', pnr('19910202', false, 22));
  const VS = B + '/lon/vinstandelsstiftelse';
  await go(VS);
  const plan = owner.locator('form:has(button:has-text("Spara villkor"))');
  await plan.locator('input[name=foundation_name]').fill('Personalstiftelsen 52'); await plan.locator('input[name=percent]').fill('10');
  await plan.locator('input[name=threshold]').fill('1000000'); await plan.locator('select[name=distribution]').selectOption('hours');
  await post(plan.locator('button:has-text("Spara villkor")')); await go(VS);
  const al = owner.locator('form:has(button:has-text("Bokför avsättningen"))');
  await al.locator('input[name=year]').fill(String(YEAR)); await al.locator('input[name=profit]').fill('3000000'); await al.locator('input[name=date]').fill(day(1));
  const hrs = al.locator('input[name^=hours_]');
  assert((await hrs.count()) === 2, 'vinstandel: timfält');
  const labels = await al.locator('label:has(input[name^=hours_])').allInnerTexts();
  for (let i = 0; i < 2; i++) await hrs.nth(i).fill(labels[i].includes('Vera') ? '2000' : '1000');
  await al.locator('button:has-text("Bokför avsättningen")').click();
  await flash('Avsättning 200 000,00 kr och särskild löneskatt 48 520,00 kr är bokförda');
  const row = owner.locator(`tr.vs-row[data-year="${YEAR}"]`);
  assert(num(await row.locator('.vs-share[data-name="Vera Vinst"]').innerText().then((s) => s.split(':')[1])) === 133333.34
    && num(await row.locator('.vs-share[data-name="Ville Vinst"]').innerText().then((s) => s.split(':')[1])) === 66666.66, 'vinstandel: fördelning ' + (await row.innerText()));
  await post(row.locator('button:has-text("Betala till stiftelsen")')); await go(VS);
  assert((await row.locator('.vs-paid').count()) === 1 && num(await owner.locator('.vs-unpaid').innerText()) === 0, 'vinstandel: betald');
  log('Del 4: vinstandelsstiftelse – 10 % över tröskeln, särskild löneskatt 24,26 %, fördelning efter timmar och inbetalning');

  // ================= Del 5: plattformsrapportering (DAC7) =================
  const PR = B + `/plattformsrapportering?year=${YEAR}`;
  await go(PR);
  const seller = async (fields, entity = false) => {
    const f = owner.locator('form:has(button:has-text("Lägg till säljare"))');
    for (const [k, v] of Object.entries(fields)) await f.locator(`input[name=${k}]`).fill(v);
    if (entity) await f.locator('input[name=entity]').check();
    await post(f.locator('button:has-text("Lägg till säljare")')); await go(PR);
  };
  const sale = async (name, quarter, activity, amount, count) => {
    const f = owner.locator('form:has(input[name=consideration])');
    await f.locator('select[name=seller_id]').selectOption({ label: name }); await f.locator('select[name=quarter]').selectOption(String(quarter));
    await f.locator('select[name=activity]').selectOption(activity); await f.locator('input[name=consideration]').fill(amount); await f.locator('input[name=activities]').fill(count);
    await post(f.locator('button:has-text("Spara")')); await go(PR);
  };
  await seller({ name: 'Anna Säljare' });
  await seller({ name: 'Hyr AB', tin: '5561234567', address: 'Gatan 1', iban: 'SE4550000000058398257466' }, true);
  await sale('Anna Säljare', 1, 'goods', '5000', '10');
  await sale('Hyr AB', 2, 'rental', '50000', '3');
  assert((await owner.locator('tr.dac-seller[data-name="Anna Säljare"]').getAttribute('data-exempt')) === '1', 'dac7: varor under gränsen undantagna');
  assert(num(await owner.locator('.dac-reportable').innerText()) === 1 && num(await owner.locator('.dac-incomplete').innerText()) === 1
    && (await owner.locator('tr.dac-seller[data-name="Hyr AB"] .dac-state').innerText()).includes('Momsregistreringsnummer'), 'dac7: saknade uppgifter ' + (await text(owner)).slice(0, 1200));
  await owner.locator('form:has(button:has-text("Markera som lämnad")) button').click();
  await flash('saknar uppgifter som måste rapporteras');
  await go(PR);
  const hyr = owner.locator('tr.dac-seller[data-name="Hyr AB"]');
  await hyr.locator('summary').click();
  await hyr.locator('input[name=vat_no]').fill('SE556123456701');
  await post(hyr.locator('button:has-text("Spara")')); await go(PR);
  assert(num(await owner.locator('.dac-incomplete').innerText()) === 0 && (await hyr.locator('.dac-state').innerText()) === 'Klar', 'dac7: komplett');
  await post(owner.locator('form:has(button:has-text("Markera som lämnad")) button')); await go(PR);
  assert((await owner.locator('.dac-status').innerText()).includes('Lämnad'), 'dac7: lämnad');
  log('Del 5: DAC7 – säljare med kvartalsersättning, undantag för små varusäljare, spärr vid saknade uppgifter och markerad som lämnad');

  await browser.close(); mailServer.close(); viesServer.close();
  console.log('Omgång 52: alla steg gick igenom');
})().catch((e) => { console.error(e); process.exit(1); });
