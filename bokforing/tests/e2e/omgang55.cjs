// E2E omgång 55: sjöinkomst och sjöfartsstöd, hyrstol, ersättning till idrottsutövare, stipendier, gräsrotsfinansiering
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

  const B = await newCompany('Bank 55 AB', '560855000');
  const MM = String(new Date().getMonth() + 1).padStart(2, '0');
  const TODAY = day(0), MONTHSTR = TODAY.slice(0, 7);


  // ================= Del 1: sjöinkomst och sjöfartsstöd =================
  await addEmp(B, 'Sven', 'Sjöman', pnr('19850303', false, 51));
  await addEmp(B, 'Olle', 'Oceanfarare', pnr('19860404', false, 52));
  const SJ = B + '/lon/sjoinkomst';
  const vessel = async (name, flag, area, ocean) => {
    await go(SJ);
    const f = owner.locator('form:has(button:has-text("Lägg till fartyg"))');
    await f.locator('input[name=name]').fill(name); await f.locator('input[name=call_sign]').fill('sabc');
    await f.locator('select[name=flag]').selectOption(flag); await f.locator('select[name=area]').selectOption(area);
    if (ocean) await f.locator('input[name=ocean]').check();
    await f.locator('button:has-text("Lägg till fartyg")').click(); await flash('Fartyget är tillagt');
  };
  await vessel('M/S Östersjö', 'SE', 'near', false);
  await vessel('M/V Pacific', 'other', 'far', true);
  const period = async (emp, ves, from, to) => {
    await go(SJ);
    const f = owner.locator('form:has(button:has-text("Lägg till period ombord"))');
    await f.locator('select[name=employee_id]').selectOption({ label: emp }); await f.locator('select[name=vessel_id]').selectOption({ label: ves });
    await f.locator('input[name=from_on]').fill(from); await f.locator('input[name=to_on]').fill(to);
    await f.locator('button:has-text("Lägg till period ombord")').click();
  };
  await period('Sven Sjöman', 'M/S Östersjö', `${MONTHSTR}-01`, `${MONTHSTR}-10`); await flash('Perioden ombord är registrerad');
  await period('Sven Sjöman', 'M/S Östersjö', `${MONTHSTR}-05`, `${MONTHSTR}-12`); await flash('överlappar');
  await period('Olle Oceanfarare', 'M/V Pacific', day(200), day(15)); await flash('Perioden ombord är registrerad');
  await go(SJ);
  const sv = owner.locator('tr.sf-row[data-name="Sven Sjöman"]');
  assert(num(await sv.locator('.sf-deduction').innerText()) === 958.9 && (await sv.locator('.sf-month').innerText()) === 'Närfart 10 dagar', 'sjöinkomst: avdrag och dagar ' + (await sv.innerText()));
  assert((await owner.locator('tr.sf-row[data-name="Olle Oceanfarare"] .sf-ocean').innerText()).includes('186 dagar – skattefri'), 'sjöinkomst: oceanfart ' + (await text(owner)).slice(0, 1500));
  assert((await owner.locator('tr.sf-vessel[data-name="M/V Pacific"]').innerText()).includes('Inget stöd'), 'sjöinkomst: inget stöd utanför EES');
  const sf = owner.locator('tr.sf-vessel[data-name="M/S Östersjö"]');
  await sf.locator('input[name=tax]').fill('5000'); await sf.locator('input[name=fees]').fill('3000');
  await sf.locator('button:has-text("Spara stöd")').click(); await flash('Sjöfartsstöd 8 000,00 kr är sparat');
  await go(SJ);
  await owner.locator(`tr.sf-support[data-period="${MONTHSTR}"] button:has-text("Sökt hos Trafikverket")`).click(); await flash('Stödet är markerat som sökt');
  await go(SJ);
  await owner.locator(`tr.sf-support[data-period="${MONTHSTR}"] button:has-text("Utbetalt")`).click(); await flash('Sjöfartsstöd 8 000,00 kr är bokfört');
  await go(SJ);
  assert((await owner.locator(`tr.sf-support[data-period="${MONTHSTR}"] .sf-paid`).count()) === 1, 'sjöinkomst: utbetalt');
  log('Del 1: sjöinkomst – avdrag per dag och fartområde, dagar för arbetsgivardeklarationen, oceanfartsregeln och sjöfartsstöd som söks och bokförs');

  // ================= Del 2: hyrstol =================
  const HS = B + '/hyrstol';
  const tenant = async (name, prefix, fTax, yes) => {
    await go(HS);
    const f = owner.locator('form:has(button:text-is("Lägg till"))');
    await f.locator('input[name=name]').fill(name); await f.locator('input[name=orgnr]').fill(orgnrFor(prefix)); await f.locator('input[name=monthly_rent]').fill('4000');
    if (fTax) await f.locator('input[name=f_tax]').check();
    for (const k of yes) await f.locator(`input[name=${k}]`).check();
    await f.locator('button:text-is("Lägg till")').click();
  };
  await tenant('Klara Klipp', '559055000', true, ['fixed_hours', 'salon_prices', 'salon_checkout']); await flash('risk för anställning: hög – kan vara anställning');
  await tenant('Nina Nagel', '559055100', false, ['salon_tools']); await flash('OBS: F-skatt saknas');
  await go(HS);
  assert((await owner.locator('tr.ch-tenant[data-name="Klara Klipp"]').getAttribute('data-risk')) === 'high' && (await owner.locator('tr.ch-tenant[data-name="Nina Nagel"]').getAttribute('data-ftax')) === 'missing', 'hyrstol: risk och F-skatt');
  await owner.locator('button:has-text("Debitera stolhyra")').click(); await flash('2 hyresgäster, 10 000,00 kr inkl. moms');
  await go(HS);
  assert(num(await owner.locator('tr.ch-charge[data-tenant="Klara Klipp"] .ch-vat').innerText()) === 1000, 'hyrstol: moms 25 %');
  assert((await owner.locator('button:has-text("Debitera stolhyra")').count()) === 0, 'hyrstol: redan debiterad');
  await post(owner.locator('tr.ch-charge[data-tenant="Klara Klipp"] button:has-text("Betald")')); await flash('Betalningen är bokförd');
  await go(HS);
  const nn = owner.locator('tr.ch-tenant[data-name="Nina Nagel"]');
  await nn.locator('summary').click(); await nn.locator('input[name=f_tax]').check();
  await nn.locator('button:has-text("Spara")').click(); await flash('risk för anställning: låg');
  await go(HS);
  assert((await owner.locator('tr.ch-tenant[data-name="Nina Nagel"]').getAttribute('data-ftax')) === 'ok', 'hyrstol: F-skatt kontrollerad');
  log('Del 2: hyrstol – bedömning av risk för anställning, F-skattekontroll, månadsdebitering med 25 % moms och betalning');

  // ================= Del 3: ersättning till idrottsutövare =================
  const IP = B + '/forening/idrott';
  await go(IP);
  await owner.fill('form:has(button:has-text("Lägg till idrottsutövare")) input[name=name]', 'Ida Idrott');
  await owner.fill('form:has(button:has-text("Lägg till idrottsutövare")) input[name=pnr]', pnr('19990909', true, 53).replace('-', ''));
  await owner.fill('form:has(button:has-text("Lägg till idrottsutövare")) input[name=sport]', 'Fotboll');
  await owner.click('button:has-text("Lägg till idrottsutövare")'); await flash('Idrottsutövaren är tillagd');
  const pay = async (kind, amount, note = '') => {
    await go(IP);
    const f = owner.locator('form:has(button:has-text("Bokför utbetalning"))');
    await f.locator('select[name=kind]').selectOption(kind); await f.locator('input[name=amount]').fill(amount); await f.locator('input[name=note]').fill(note);
    await f.locator('button:has-text("Bokför utbetalning")').click();
  };
  await pay('fee', '20000'); await flash('kvar till gränsen');
  await pay('travel', '1500'); await flash('Ange vad kvittot avser');
  await pay('travel', '1500', 'Tåg till bortamatch'); await flash('kvar till gränsen');
  await pay('fee', '20000'); await flash('skatteavdrag 6 000,00 kr. Gränsen är nådd');
  await go(IP);
  const ida = owner.locator('tr.ip-row[data-name="Ida Idrott"]');
  assert((await ida.getAttribute('data-over')) === '1' && num(await ida.locator('.ip-fees').innerText()) === 40000, 'idrott: över gränsen');
  assert(nb(await ida.locator('.ip-untaxed').innerText()).includes('20000,00'), 'idrott: skatt saknas på tidigare utbetalning');
  await ida.locator('button:has-text("Boka avgifter 12 568,00 kr")').click(); await flash('Arbetsgivaravgifter 12 568,00 kr är bokförda');
  await go(IP);
  assert((await owner.locator('tr.ip-row[data-name="Ida Idrott"] .ip-booked').count()) === 1, 'idrott: avgifter bokförda');
  log('Del 3: idrottsersättning – avgiftsfritt under halva prisbasbeloppet, 30 % skatt och arbetsgivaravgifter på hela ersättningen när gränsen nås');

  // ================= Del 4: stipendier =================
  const ST = B + '/stipendier';
  await go(ST);
  await owner.fill('form:has(button:has-text("Lägg till fond")) input[name=name]', 'Studiefonden');
  await owner.fill('form:has(button:has-text("Lägg till fond")) input[name=purpose]', 'Främja studier inom naturvetenskap');
  await owner.fill('form:has(button:has-text("Lägg till fond")) input[name=capital]', '50000');
  await owner.click('button:has-text("Lägg till fond")'); await flash('Fonden är tillagd');
  const award = async (recipient, amount, flags) => {
    await go(ST);
    const f = owner.locator('form:has(button:has-text("Besluta stipendium"))');
    await f.locator('input[name=recipient]').fill(recipient); await f.locator('input[name=amount]').fill(amount); await f.locator('input[name=minutes_ref]').fill('Styrelseprotokoll § 4');
    for (const k of flags) await f.locator(`input[name=${k}]`).check();
    await f.locator('button:has-text("Besluta stipendium")').click();
  };
  await award('Sara Student', '20000', ['for_education']); await flash('Stipendiet måste rymmas inom fondens ändamål');
  await award('Sara Student', '20000', ['within_purpose', 'for_education']); await flash('skattefritt. Kvar i fonden 30 000,00 kr');
  await award('Per Periodisk', '10000', ['within_purpose', 'periodic']); await flash('skattepliktigt');
  await award('Gustav Girig', '25000', ['within_purpose']); await flash('Fonden räcker inte');
  await go(ST);
  assert(num(await owner.locator('tr.st-fund[data-name="Studiefonden"] .st-left').innerText()) === 20000, 'stipendier: kvar i fonden');
  assert((await owner.locator('tr.st-award[data-recipient="Sara Student"] button:has-text("Redovisat")').count()) === 0, 'stipendier: skattefritt redovisas inte');
  await owner.locator('tr.st-award[data-recipient="Per Periodisk"] button:has-text("Redovisat i AGI")').click(); await flash('Stipendiet är markerat som redovisat');
  log('Del 4: stipendier – styrelsebeslut inom ändamålet, fondens medel, skattebedömning och redovisning av skattepliktiga stipendier');

  // ================= Del 5: gräsrotsfinansiering =================
  const CF = B + '/grasrotsfinansiering';
  const campaign = async (name, kind, extra = {}) => {
    await go(CF);
    const f = owner.locator('form:has(button:text-is("Lägg till"))');
    await f.locator('input[name=name]').fill(name); await f.locator('input[name=platform]').fill('Folkfinans'); await f.locator('select[name=kind]').selectOption(kind);
    await f.locator('input[name=goal]').fill('100000'); await f.locator('input[name=ends_on]').fill(day(1));
    for (const [k, v] of Object.entries(extra)) await f.locator(`input[name=${k}]`).fill(v);
    await f.locator('button:text-is("Lägg till")').click(); await flash('Kampanjen är tillagd');
  };
  await campaign('Nya brädspelet', 'reward');
  await campaign('Lånekampanj', 'loan', { interest_pct: '12', term_months: '3' });
  await campaign('Aktiekampanj', 'equity', { quota_value: '1' });
  const settle = async (name, raised, fee, feeVat, shares) => {
    await go(CF);
    const r = owner.locator(`tr.cf-row[data-name="${name}"]`);
    await r.locator('input[name=raised]').fill(raised); await r.locator('input[name=fee]').fill(fee); await r.locator('input[name=fee_vat]').fill(feeVat);
    if (shares) await r.locator('input[name=shares]').fill(shares);
    await r.locator('button:has-text("Bokför utbetalning")').click();
  };
  await settle('Nya brädspelet', '125000', '6250', '1250'); await flash('Utbetalningen 118 750,00 kr är bokförd – utgående moms 25 000,00 kr');
  await settle('Aktiekampanj', '50000', '2500', '500', '60000'); await flash('kan inte överstiga');
  await settle('Aktiekampanj', '50000', '2500', '500', '1000'); await flash('Utbetalningen 47 500,00 kr är bokförd');
  await settle('Lånekampanj', '30000', '0', '0'); await flash('Utbetalningen 30 000,00 kr är bokförd');
  await go(CF);
  assert((await owner.locator('tr.cf-row[data-name="Nya brädspelet"] .cf-settled').innerText()).includes('(125 %)'), 'gräsrot: andel av målet');
  await owner.locator('tr.cf-row[data-name="Lånekampanj"] summary').click();
  assert((await owner.locator('tr.cf-row[data-name="Lånekampanj"] .cf-plan tbody tr').count()) === 3, 'gräsrot: amorteringsplan');
  await owner.locator('tr.cf-row[data-name="Nya brädspelet"] button:has-text("Belöningar levererade")').click(); await flash('Belöningarna är markerade som levererade');
  log('Del 5: gräsrotsfinansiering – belöning med utgående moms vid betalning, aktier mot aktiekapital och överkursfond, lån med amorteringsplan och plattformens avgift');

  await browser.close(); mailServer.close(); viesServer.close();
  console.log('Omgång 55: alla steg gick igenom');
})().catch((e) => { console.error(e); process.exit(1); });
