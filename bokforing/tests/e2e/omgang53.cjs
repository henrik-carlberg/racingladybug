// E2E omgång 53: utsända och gränsgångare, förbättringar i hyrd lokal, avräkning av utländsk skatt, A-SINK, konst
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

  const B = await newCompany('Utland 53 AB', '560853000');

  // ================= Del 1: utsända och gränsgångare =================
  await addEmp(B, 'Ulf', 'Utsänd', pnr('19850505', false, 31));
  await addEmp(B, 'Ulla', 'Usa', pnr('19860606', true, 32));
  const PW = B + '/lon/utsanda';
  const posted = async (emp, f) => {
    await go(PW);
    const form = owner.locator('form:has(button:text-is("Registrera"))');
    await form.locator('select[name=employee_id]').selectOption({ label: emp });
    for (const [k, v] of Object.entries(f)) {
      if (typeof v === 'boolean') { if (v) await form.locator(`input[name=${k}]`).check(); }
      else await form.locator(`input[name=${k}]`).fill(v);
    }
    await post(form.locator('button:text-is("Registrera")')); await go(PW);
  };
  await posted('Ulf Utsänd', { country: 'DE', start_on: `${YEAR}-01-01`, end_on: `${YEAR}-12-31`, days_abroad: '220', days_in_sweden: '40' });
  await posted('Ulla Usa', { country: 'US', start_on: `${YEAR}-06-01`, end_on: `${YEAR + 1}-01-31`, days_abroad: '200', days_in_sweden: '20', taxed_abroad: true });
  const ulf = owner.locator('tr.pw-row[data-name="Ulf Utsänd"]'), ulla = owner.locator('tr.pw-row[data-name="Ulla Usa"]');
  assert((await ulf.getAttribute('data-social')) === 'SE' && (await ulf.getAttribute('data-rule')) === 'one_year' && (await ulf.getAttribute('data-a1')) === 'missing', 'utsända: Ulf ' + (await ulf.innerText()));
  assert((await ulla.getAttribute('data-rule')) === 'six_months' && (await ulla.getAttribute('data-a1')) === 'not_needed', 'utsända: Ulla ' + (await ulla.innerText()));
  assert(num(await owner.locator('.pw-attention').innerText()) === 1, 'utsända: A1 att åtgärda');
  await ulf.locator('summary').click();
  await ulf.locator('input[name=a1_from]').fill(`${YEAR}-01-01`); await ulf.locator('input[name=a1_to]').fill(`${YEAR}-12-31`);
  await post(ulf.locator('button:has-text("Spara")')); await go(PW);
  assert((await ulf.getAttribute('data-a1')) === 'ok' && num(await owner.locator('.pw-attention').innerText()) === 0, 'utsända: A1 registrerat');
  log('Del 1: utsända – svenska avgifter med A1 inom EU, ettårs- och sexmånadersregeln och påminnelse när A1 saknas');

  // ================= Del 2: förbättringar i hyrd lokal =================
  const LH = B + '/anlaggningar/annans-fastighet';
  await go(LH);
  const lf = owner.locator('form:has(button:text-is("Registrera"))');
  await lf.locator('input[name=name]').fill('Ombyggnad kontor'); await lf.locator('input[name=premises]').fill('Storgatan 1');
  await lf.locator('input[name=cost]').fill('480000'); await lf.locator('input[name=acquired_on]').fill(`${YEAR}-01-15`); await lf.locator('input[name=lease_end]').fill(`${YEAR + 3}-12-31`);
  await lf.locator('button:text-is("Registrera")').click();
  await flash('skrivs av på 48 månader (begränsat av hyrestiden)');
  const lh = owner.locator('tr.lh-row[data-name="Ombyggnad kontor"]');
  await lh.locator('input[name=lease_end]').fill(`${YEAR + 1}-12-31`);
  await lh.locator('button:has-text("Ändra")').click();
  await flash('avskrivningstid 24 månader');
  await go(B + '/anlaggningar');
  await owner.fill('input[name=period]', `${YEAR}-11`);
  await post(owner.locator('button:has-text("Bokför avskrivningar")'));
  await go(LH);
  assert(num(await lh.locator('.lh-value').innerText()) === 260000 && num(await lh.locator('.lh-life').innerText()) === 24, 'hyrd lokal: bokfört värde ' + (await lh.innerText()));
  await lh.locator('input[name=lease_end]').fill(`${YEAR}-06-30`);
  await lh.locator('button:has-text("Ändra")').click();
  await flash('bokförda avskrivningsmånader');
  log('Del 2: förbättringar i hyrd lokal – 20 år begränsat av hyrestiden, omräkning vid ändrat avtal och avskrivning i anläggningsregistret');

  // ================= Del 3: avräkning av utländsk skatt =================
  const FT = (y) => B + `/skatt/utlandsk-skatt?year=${y}`;
  const fitem = async (y, f) => {
    await go(FT(y));
    const form = owner.locator('form:has(button:text-is("Lägg till"))');
    await form.locator('input[name=received_on]').fill(`${y}-05-15`);
    for (const [k, v] of Object.entries(f)) { if (k === 'kind') await form.locator('select[name=kind]').selectOption(v); else await form.locator(`input[name=${k}]`).fill(v); }
    await post(form.locator('button:text-is("Lägg till")')); await go(FT(y));
  };
  const compute = async (y, taxable, tax) => {
    await go(FT(y));
    const form = owner.locator('form:has(button:has-text("Beräkna avräkning"))');
    await form.locator('input[name=taxable_income]').fill(taxable); await form.locator('input[name=swedish_tax]').fill(tax);
    await form.locator('button:has-text("Beräkna avräkning")').click();
  };
  await fitem(YEAR - 1, { country: 'US', kind: 'dividend', payer: 'US Corp', gross: '10000', withheld: '1500', treaty_pct: '15' });
  await compute(YEAR - 1, '0', '0');
  await flash('Spärrbelopp 0,00 kr – avräknas 0,00 kr, sparas 1 500,00 kr');
  await fitem(YEAR, { country: 'US', kind: 'dividend', payer: 'US Corp', gross: '10000', withheld: '3000', treaty_pct: '15' });
  assert(num(await owner.locator('.ft-creditable').innerText()) === 1500 && num(await owner.locator('.ft-excess').innerText()) === 1500, 'utländsk skatt: avtalsnivå ' + (await text(owner)).slice(0, 800));
  const fr = owner.locator('tr.ft-row[data-payer="US Corp"]');
  await post(fr.locator('button:has-text("Spara")')); await go(FT(YEAR));
  assert((await fr.locator('.ft-reclaim').innerText()).includes('Begärt'), 'utländsk skatt: återkrav');
  await compute(YEAR, '100000', '20600');
  await flash('Spärrbelopp 2 060,00 kr – avräknas 2 060,00 kr, sparas 0,00 kr');
  await go(FT(YEAR - 1));
  assert((await owner.locator('text=Ett senare år är redan beräknat').count()) === 1, 'utländsk skatt: spärr för tidigare år');
  log('Del 3: avräkning av utländsk skatt – avtalsnivå och återkrav, spärrbelopp och sparat belopp från föregående år');

  // ================= Del 4: A-SINK =================
  const AS = B + '/a-sink';
  const payee = async (name, kind, country) => {
    await go(AS);
    const f = owner.locator('form:has(button:has-text("Lägg till mottagare"))');
    await f.locator('input[name=name]').fill(name); await f.locator('select[name=kind]').selectOption(kind); await f.locator('input[name=country]').fill(country);
    await post(f.locator('button:has-text("Lägg till mottagare")')); await go(AS);
  };
  const pay = async (name, fee, exempt, reason) => {
    await go(AS);
    const f = owner.locator('form:has(button:has-text("Bokför utbetalning"))');
    const opts = await f.locator('select[name=payee_id] option').allInnerTexts();
    await f.locator('select[name=payee_id]').selectOption({ label: opts.find((o) => o.startsWith(name)) });
    await f.locator('input[name=event]').fill('Sommarfest'); await f.locator('input[name=fee]').fill(fee);
    if (exempt) await f.locator('input[name=exempt]').check();
    if (reason) await f.locator('input[name=exempt_reason]').fill(reason);
    await f.locator('button:has-text("Bokför utbetalning")').click();
  };
  await payee('Band Abroad', 'artist', 'GB');
  await payee('Tour Company Ltd', 'group', 'IE');
  await pay('Band Abroad', '20000');
  await flash('A-SINK 3 000,00 kr, att betala ut 17 000,00 kr, arbetsgivaravgifter 6 284,00 kr');
  await pay('Tour Company Ltd', '5000', true, '');
  await flash('Ange varför ersättningen är undantagen');
  await pay('Tour Company Ltd', '5000', true, 'Skatteavtal med Irland');
  await flash('A-SINK 0,00 kr, att betala ut 5 000,00 kr');
  await go(AS);
  const per = owner.locator(`tr.as-period[data-period="${day(0).slice(0, 7)}"]`);
  assert(num(await per.locator('.as-tax').innerText()) === 3000, 'a-sink: period ' + (await per.innerText()));
  await post(per.locator('button:has-text("Redovisad")')); await go(AS);
  assert((await per.locator('.as-reported').count()) === 1, 'a-sink: redovisad');
  log('Del 4: A-SINK – 15 % med arbetsgivaravgifter utan A1, undantag med skäl och redovisning per månad');

  // ================= Del 5: konst =================
  const AR = B + '/anlaggningar/konst';
  const art = async (title, cost, lasting, book) => {
    await go(AR);
    const f = owner.locator('form:has(button:text-is("Registrera"))');
    await f.locator('input[name=title]').fill(title); await f.locator('input[name=cost]').fill(cost);
    if (!lasting) await f.locator('input[name=lasting]').uncheck();
    if (book) await f.locator('input[name=book]').check();
    await f.locator('button:text-is("Registrera")').click();
  };
  await art('Oljemålning', '100000', true, true);
  await flash('bestående värde');
  await art('Affischer', '20000', false, false);
  await flash('direktavdrag');
  await art('Skulptur dekor', '40000', false, true);
  await flash('inventarie som skrivs av');
  await go(AR);
  assert(num(await owner.locator('.art-lasting').innerText()) === 100000 && num(await owner.locator('.art-dep').innerText()) === 40000, 'konst: summor ' + (await text(owner)).slice(0, 800));
  assert((await owner.locator('tr.art-row[data-title="Affischer"]').getAttribute('data-treatment')) === 'expense', 'konst: direktavdrag');
  await go(B + '/anlaggningar');
  assert((await text(owner)).includes('Konst: Skulptur dekor'), 'konst: inventarie i anläggningsregistret');
  for (const t of ['Skulptur dekor', 'Oljemålning']) {
    await go(AR);
    await owner.locator(`tr.art-row[data-title="${t}"] button:has-text("Avyttrad")`).click();
    await flash('avyttrat och bokat bort');
  }
  await go(AR);
  assert(num(await owner.locator('.art-lasting').innerText()) === 0 && num(await owner.locator('.art-dep').innerText()) === 0, 'konst: efter avyttring ' + (await text(owner)).slice(0, 800));
  log('Del 5: konst – bestående värde utan avskrivning, direktavdrag under halvt prisbasbelopp och avskrivning som inventarie');

  await browser.close(); mailServer.close(); viesServer.close();
  console.log('Omgång 53: alla steg gick igenom');
})().catch((e) => { console.error(e); process.exit(1); });
