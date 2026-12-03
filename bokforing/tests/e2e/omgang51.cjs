// E2E omgång 51: anställningsstöd, kost- och bostadsförmån, personalköp, sjukvårdsförsäkring, parkering och laddning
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

  const newCompany = async (name, prefix) => {
    await owner.goto(BASE + '/');
    await owner.fill('input[name=name]', name);
    await owner.selectOption('select[name=company_type]', 'AB');
    await owner.fill('input[name=orgnr]', orgnrFor(String(prefix + (Date.now() % 900000)).slice(0, 9)));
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

  const addFy = async (B, y) => {
    await owner.goto(B + '/installningar');
    if (await owner.locator(`input[name=start][value="${y}-01-01"]`).count()) return;
    await owner.fill('form:has(button:has-text("Lägg till")) input[name=start]', `${y}-01-01`);
    await owner.fill('form:has(button:has-text("Lägg till")) input[name=end]', `${y}-12-31`);
    await owner.click('form:has(input[name=end]) button:has-text("Lägg till")');
    await owner.locator('text=Räkenskapsåret är tillagt').waitFor();
  };

  const num = (s) => Number(nb(s).replace(/[−–]/g, '-').replace(',', '.'));
  const addEmp = async (B, f, l, pn, extra = {}) => {
    await owner.goto(B + '/lon/anstallda');
    await owner.fill('input[name=first_name]', f); await owner.fill('input[name=last_name]', l);
    await owner.fill('input[name=personal_number]', pn); await owner.fill('input[name=monthly_salary]', '30000'); await owner.fill('input[name=tax_table]', '32');
    for (const [k, v] of Object.entries(extra)) await owner.fill(`form:has(input[name=first_name]) input[name=${k}]`, v);
    await owner.click('form:has(input[name=first_name]) button:has-text("Spara")'); await owner.waitForURL(/ok=/);
  };

  const absence = async (B, name, kind, from, to) => {
    await owner.goto(B + '/lon/franvaro');
    await owner.selectOption('select[name=employee_id]', { label: name }); await owner.selectOption('select[name=kind]', kind);
    await owner.fill('input[name=from]', from); await owner.fill('input[name=to]', to);
    await owner.click('button:has-text("Registrera frånvaro")'); await owner.waitForURL(/ok=/);
  };

  // Giltigt personnummer (ÅÅÅÅMMDD-NNNC) – kön styrs av näst sista siffran
  const pnr = (birth, female, serial = 12) => { const s = String(serial).padStart(2, '0') + (female ? '4' : '3'); const nine = birth.slice(2) + s; for (let c = 0; c < 10; c++) if (luhn(nine + c)) return `${birth}-${s}${c}`; };
  const MM = String(MONTH).padStart(2, '0');
  const newRun = async (B) => {
    await owner.goto(B + '/lon'); await owner.fill('input[name=period]', `${YEAR}-${MM}`); await owner.fill('input[name=payment_date]', `${YEAR}-${MM}-25`);
    await owner.click('button:has-text("Ny lönekörning")'); await owner.waitForURL(/\/lon\/\d+/); return owner.url().split('?')[0];
  };

  const bookRun = async (url) => { await owner.goto(url); await owner.click('button:text-is("Bokför lönekörning")'); await owner.locator('text=Lönekörningen är bokförd').waitFor(); };
  const runRows = async (url, re) => { await owner.goto(url); const out = []; for (const r of await owner.locator('tr:has(input[name^=desc_])').all()) { const d = await r.locator('input[name^=desc_]').inputValue(); if (re.test(d)) out.push([d, num(await r.locator('input[name^=amount_]').inputValue())]); } return out; };
  const pad = (n) => String(n).padStart(2, '0');
  const pm0 = new Date(YEAR, MONTH - 2, 1); const PREV = `${pm0.getFullYear()}-${pad(pm0.getMonth() + 1)}`;
  const nm0 = new Date(YEAR, MONTH + 1, 0); const NEXT_END = `${nm0.getFullYear()}-${pad(nm0.getMonth() + 1)}-${pad(nm0.getDate())}`;
  const THIS = `${YEAR}-${MM}`;
  const DAYS = new Date(YEAR, MONTH, 0).getDate();

  // ── Del 1: anställningsstöd ──
  const AS = await newCompany('Stödda AB', '560810000');
  await addEmp(AS, 'Lisa', 'Lön', pnr('19900101', true, 61));
  await addEmp(AS, 'Olle', 'Ny', pnr('19910202', false, 62));
  const asRun = await newRun(AS);
  await bookRun(asRun);
  const decision = async (name, kind, pct, cap, from, to) => {
    await owner.goto(AS + '/lon/anstallningsstod'); const f = owner.locator('form:has(button:has-text("Registrera beslut"))');
    await f.locator('select[name=employee_id]').selectOption({ label: name }); await f.locator('select[name=kind]').selectOption(kind);
    await f.locator('input[name=percent]').fill(pct); if (cap) await f.locator('input[name=cost_cap]').fill(cap);
    await f.locator('input[name=period_from]').fill(from); await f.locator('input[name=period_to]').fill(to);
    await f.locator('button').click(); await owner.locator('text=Beslutet är registrerat').waitFor();
  };
  await decision('Lisa Lön', 'lonebidrag', '80', '30000', `${PREV}-01`, NEXT_END);
  await decision('Olle Ny', 'nystart', '50', '', day(20), day(-10));
  const lisa = owner.locator('section.es-support[data-name="Lisa Lön"]');
  const cur = lisa.locator(`tr.es-month[data-month="${THIS}"]`);
  // 30 000 kr lön + 31,42 % avgift = 39 426 kr; taket 30 000 kr × 80 % = 24 000 kr
  if (num(await cur.locator('td').nth(1).innerText()) !== 39426 || num(await cur.locator('.es-amount').innerText()) !== 24000) throw new Error('anställningsstöd: belopp ' + (await text(owner)).slice(0, 1200));
  if (!(await lisa.locator(`tr.es-month[data-month="${PREV}"]`).innerText()).includes('Ingen bokförd lön')) throw new Error('anställningsstöd: månad utan lön');
  if (!(await owner.locator('section.es-support[data-name="Olle Ny"] .es-ending').count()) || (await owner.locator('.es-todo').innerText()).trim() !== '1') throw new Error('anställningsstöd: löper ut ' + (await text(owner)).slice(0, 800));
  await cur.locator('button:has-text("Rekvirera")').click(); await owner.locator('text=är rekvirerat och bokfört').waitFor();
  if ((await cur.getAttribute('data-claimed')) !== '1' || num(await owner.locator('.es-unpaid').innerText()) !== 24000) throw new Error('anställningsstöd: rekvirerat');
  await cur.locator('a:has-text("Visa")').click(); await owner.waitForURL(/verifikationer\/\d+/);
  const asv = nb(await text(owner)); if (!asv.includes('1680') || !asv.includes('3988') || !asv.includes('24000,00')) throw new Error('anställningsstöd: verifikation ' + asv.slice(0, 600));
  await owner.goto(AS + '/lon/anstallningsstod'); await cur.locator('button:has-text("Utbetalt")').click(); await owner.locator('text=Utbetalningen är bokförd').waitFor();
  if (!(await cur.locator('.es-paid').count()) || num(await owner.locator('.es-unpaid').innerText()) !== 0) throw new Error('anställningsstöd: utbetalt');
  log('Del 1: anställningsstöd – lönebidrag 80 % på lönekostnad upp till taket ur bokförd lön, rekvisition på 1680/3988, utbetalning och beslut som löper ut');

  // ── Del 2: kost- och bostadsförmån ──
  const KF = await newCompany('Matglada AB', '560820000');
  await addEmp(KF, 'Kim', 'Kock', pnr('19920303', false, 63));
  const kfRun = await newRun(KF);
  await owner.goto(KF + '/lon/kostforman');
  const kim = owner.locator('tr.mb-row[data-name="Kim Kock"]');
  const meals = async (full, lunch, bf, own) => { await owner.goto(KF + '/lon/kostforman'); await kim.locator('input[name=full_days]').fill(full); await kim.locator('input[name=lunches]').fill(lunch); await kim.locator('input[name=breakfasts]').fill(bf); await kim.locator('input[name=own_payment]').fill(own); await kim.locator('button:has-text("Spara")').click(); await owner.locator('text=Måltiderna är sparade').waitFor(); };
  await meals('2', '10', '5', '100');
  // 2 × 310 + 10 × 124 + 5 × 62 − 100 = 2 070 kr
  if (num(await kim.locator('.mb-meal').innerText()) !== 2070) throw new Error('kostförmån: schablon ' + (await text(owner)).slice(0, 800));
  const hf = owner.locator('form:has(button:has-text("Registrera bostad"))');
  await hf.locator('input[name=description]').fill('Lägenhet Storgatan 1'); await hf.locator('input[name=monthly_value]').fill('8000'); await hf.locator('input[name=own_payment]').fill('2000');
  await hf.locator('button').click(); await owner.locator('text=Bostaden är registrerad').waitFor();
  if (num(await kim.locator('.mb-housing').innerText()) !== 6000) throw new Error('bostadsförmån: marknadshyra minus hyra');
  await kim.locator('button:has-text("på lönen")').click(); await owner.locator('text=Förmånen är lagd på lönekörningen').waitFor();
  await meals('2', '12', '5', '100');
  if (!(await kim.locator('button:has-text("Lägg 248,00 på lönen")').count())) throw new Error('kostförmån: bara ändringen kvar ' + (await text(owner)).slice(0, 800));
  await kim.locator('button:has-text("på lönen")').click(); await owner.locator('text=Förmånen är lagd på lönekörningen').waitFor();
  if (num((await kim.locator('.mb-onpayroll').innerText()).replace(/[^\d,]/g, '')) !== 8318) throw new Error('kostförmån: lagd på lönen');
  const kr1 = await runRows(kfRun, /förmån/);
  if (kr1.reduce((a, r) => a + r[1], 0) !== 8318 || !kr1.some((r) => r[0].startsWith('Bostadsförmån') && r[1] === 6000)) throw new Error('kostförmån: rader på lönespecen ' + JSON.stringify(kr1));
  log('Del 2: kost- och bostadsförmån – schablon 310/124/62 kr minus egen betalning, bostad till marknadshyra, lagd på lönen och bara ändringen läggs på igen');

  // ── Del 3: personalköp ──
  const PK = await newCompany('Cykelbolaget AB', '560830000');
  await addEmp(PK, 'Sara', 'Säljare', pnr('19930404', true, 64));
  const pkRun = await newRun(PK);
  const purchase = async (desc, list, disc, cost, paid, deduct, book) => {
    await owner.goto(PK + '/lon/personalkop'); const f = owner.locator('form:has(button:has-text("Registrera köp"))');
    await f.locator('input[name=description]').fill(desc); await f.locator('input[name=list_price]').fill(list); await f.locator('input[name=customer_discount]').fill(disc);
    await f.locator('input[name=cost_price]').fill(cost); await f.locator('input[name=paid_price]').fill(paid);
    if (deduct) await f.locator('input[name=deduct_from_pay]').check(); if (book) await f.locator('input[name=book]').check();
    await f.locator('button').click(); await owner.locator('text=Köpet är registrerat').waitFor();
  };
  await purchase('Hjälm', '1000', '10', '400', '900', false, false);
  await purchase('Cykel', '10000', '10', '6000', '5000', true, true);
  const cyk = owner.locator('tr.spu-row:has-text("Cykel")');
  if ((await cyk.getAttribute('data-benefit')) !== '4000' || !(await cyk.locator('.spu-belowcost').count()) || num(await owner.locator('.spu-benefit').innerText()) !== 4000) throw new Error('personalköp: förmån ' + (await text(owner)).slice(0, 800));
  if (!(await owner.locator('tr.spu-row:has-text("Hjälm")').innerText()).includes('–')) throw new Error('personalköp: rabatt inom kundrabatt');
  await cyk.locator('button:has-text("Lägg på lönen")').click(); await owner.locator('text=Köpet är lagt på lönekörningen').waitFor();
  if (!(await cyk.locator('.spu-onpayroll').count())) throw new Error('personalköp: lagd på lönen');
  const pr = await runRows(pkRun, /Personal/);
  if (pr.length !== 2 || !pr.some((r) => r[0].startsWith('Personalrabatt') && r[1] === 4000) || !pr.some((r) => r[0].startsWith('Personalköp') && r[1] === 5000)) throw new Error('personalköp: rader på lönespecen ' + JSON.stringify(pr));
  await owner.goto(PK + '/verifikationer'); await owner.locator('tr:has-text("Personalköp Sara") a').first().click(); await owner.waitForURL(/verifikationer\/\d+/);
  const pv = nb(await text(owner)); if (!pv.includes('1610') || !pv.includes('3001') || !pv.includes('2611') || !pv.includes('1000,00')) throw new Error('personalköp: verifikation ' + pv.slice(0, 600));
  log('Del 3: personalköp – rabatt utöver kundrabatt blir förmån, under självkostnad flaggas, förmån och nettolöneavdrag på lönen och försäljningen bokförd på 1610/3001/2611');

  // ── Del 4: sjukvårdsförsäkring ──
  const SV = await newCompany('Friskförsäkrade AB', '560840000');
  await addEmp(SV, 'Hans', 'Hel', pnr('19940505', false, 65));
  await addEmp(SV, 'Ida', 'Halv', pnr('19950606', true, 66));
  const svRun = await newRun(SV);
  await owner.goto(SV + '/lon/sjukvardsforsakring');
  const nf = owner.locator('form:has(button:has-text("Registrera försäkring"))');
  await nf.locator('input[name=insurer]').fill('Vårdbolaget'); await nf.locator('input[name=yearly_premium]').fill('6000'); await nf.locator('input[name=valid_from]').fill(`${YEAR}-01-01`);
  await nf.locator('button').click(); await owner.locator('text=Försäkringen är registrerad').waitFor();
  const ins = owner.locator('section.hi-insurance[data-insurer="Vårdbolaget"]');
  const member = async (name, from) => { const f = ins.locator('form:has(button:has-text("Lägg till anställd"))'); await f.locator('select[name=employee_id]').selectOption({ label: name }); await f.locator('input[name=joined_on]').fill(from); await f.locator('button').click(); await owner.locator('text=Den anställda är tillagd').waitFor(); };
  await member('Hans Hel', `${YEAR}-01-01`);
  await member('Ida Halv', `${THIS}-16`);
  const idaExp = Math.round(500 * (DAYS - 15) / DAYS * 0.6 * 100) / 100;
  if (num(await ins.locator('tr.hi-member[data-name="Hans Hel"] .hi-benefit').innerText()) !== 300 || num(await ins.locator('tr.hi-member[data-name="Ida Halv"] .hi-benefit').innerText()) !== idaExp) throw new Error('sjukvårdsförsäkring: 60 % av premien ' + (await text(owner)).slice(0, 800));
  await ins.locator('tr.hi-member[data-name="Hans Hel"] button:has-text("på lönen")').click(); await owner.locator('text=Förmånen är lagd på lönekörningen').waitFor();
  if (!(await ins.locator('tr.hi-member[data-name="Hans Hel"] .hi-onpayroll').count())) throw new Error('sjukvårdsförsäkring: lagd på lönen');
  await ins.locator('tr.hi-member[data-name="Ida Halv"] input[name=left_on]').fill(`${THIS}-10`); await ins.locator('tr.hi-member[data-name="Ida Halv"] button:has-text("Avsluta")').click();
  await owner.locator('text=Kunde inte avsluta').waitFor();
  const pf = ins.locator('form:has(button:has-text("Bokför premie"))'); await pf.locator('input[name=amount]').fill('12000'); await pf.locator('button').click(); await owner.locator('text=Premien är bokförd').waitFor();
  const hr = await runRows(svRun, /Sjukvårdsförsäkring/);
  if (hr.length !== 1 || hr[0][1] !== 300) throw new Error('sjukvårdsförsäkring: rad på lönespecen ' + JSON.stringify(hr));
  log('Del 4: sjukvårdsförsäkring – 60 % av premien per månad, del av månaden för ny medlem, lagd på lönen, felaktigt slutdatum stoppas och premien bokförd');

  // ── Del 5: parkering och laddning ──
  const PA = await newCompany('Parkerade AB', '560850000');
  await addEmp(PA, 'Ulla', 'Ladd', pnr('19960707', true, 67));
  await addEmp(PA, 'Ville', 'Väg', pnr('19970808', false, 68));
  const paRun = await newRun(PA);
  const space = async (label, value) => { await owner.goto(PA + '/lon/parkering'); const f = owner.locator('form:has(button:has-text("Lägg till plats"))'); await f.locator('input[name=label]').fill(label); await f.locator('input[name=market_value]').fill(value); await f.locator('button').click(); await owner.locator('text=Platsen är registrerad').waitFor(); };
  await space('P1', '1200'); await space('P2', '1200');
  await owner.waitForLoadState('networkidle');
  const p1 = owner.locator('tr.pk-space[data-label="P1"]'); const p2 = owner.locator('tr.pk-space[data-label="P2"]');
  await p1.locator('select[name=employee_id]').selectOption({ label: 'Ulla Ladd' }); await p1.locator('input[name=own_payment]').fill('200'); await p1.locator('button:has-text("Spara")').click(); await owner.locator('text=Platsen är sparad').waitFor();
  await owner.waitForLoadState('networkidle');
  await p2.locator('select[name=employee_id]').selectOption({ label: 'Ville Väg' }); await p2.locator('input[name=business_need]').check(); await Promise.all([owner.waitForResponse((r) => r.request().method() === 'POST'), p2.locator('button:has-text("Spara")').click()]); await owner.waitForLoadState('networkidle');
  if (num(await p1.locator('.pk-benefit').innerText()) !== 1000 || num(await p2.locator('.pk-benefit').innerText()) !== 0) throw new Error('parkering: förmån ' + (await text(owner)).slice(0, 800));
  await owner.goto(PA + '/lon/parkering'); await owner.waitForLoadState('networkidle');
  const cf = owner.locator('form:has(button:has-text("Registrera laddning"))');
  await cf.locator('select[name=employee_id]').selectOption({ label: 'Ulla Ladd' }); await cf.locator('input[name=kwh]').fill('30,5'); await cf.locator('input[name=price_per_kwh]').fill('2'); await owner.waitForLoadState('networkidle'); await cf.locator('button').click(); await owner.locator('text=Laddningen är registrerad').waitFor().catch(async () => { throw new Error('laddning: registrera ' + JSON.stringify(await cf.evaluate((f) => [...f.elements].map((e) => [e.name, e.value, e.validationMessage])))); });
  const ulla = owner.locator('tr.pk-charging[data-name="Ulla Ladd"]');
  if (num(await ulla.locator('.pk-cvalue').innerText()) !== 61 || num(await owner.locator('.pk-total').innerText()) !== 1061) throw new Error('laddning: förmån ' + (await text(owner)).slice(0, 800));
  const post = async (loc) => { await Promise.all([owner.waitForResponse((r) => r.request().method() === 'POST'), loc.click()]); await owner.waitForLoadState('networkidle'); };
  await post(p1.locator('button:has-text("på lönen")'));
  await owner.goto(PA + '/lon/parkering'); await owner.waitForLoadState('networkidle');
  await post(ulla.locator('button:has-text("på lönen")'));
  await owner.goto(PA + '/lon/parkering');
  if ((await owner.locator('.pk-onpayroll').count()) !== 2) throw new Error('parkering: lagd på lönen');
  const pa = await runRows(paRun, /Parkering|Laddning/);
  if (pa.length !== 2 || pa.reduce((a, r) => a + r[1], 0) !== 1061) throw new Error('parkering: rader på lönespecen ' + JSON.stringify(pa));
  log('Del 5: parkering och laddning – marknadsvärde minus egen betalning, bil i tjänsten skattefri, laddning till elpriset och båda lagda på lönen');

  await browser.close(); mailServer.close(); viesServer.close();
  console.log('Omgång 51: alla steg gick igenom');
})().catch((e) => { console.error(e); process.exit(1); });
