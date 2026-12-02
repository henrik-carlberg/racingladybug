// E2E omgång 45: kundundersökning, avskrivningsprognos, besparingsprogram, kompetensmatris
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

  // Riksbankens kurs-API (testserver): EUR 11,00
  const fxServer = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(req.url.includes('SEKEURPMI') ? { date: day(0), value: 11.0 } : { date: day(0), value: 10.0 })); }).listen(3321);

  // ── Del 1 och 2: skyddsronder – att göra-listan uppdateras direkt när något sparas (cachen nollställs) ──
  const SR = await newCompany('Skyddsbolaget AB', '560710000');
  await owner.goto(SR + '/arbetsmiljo/skyddsronder');
  await owner.fill('input[name=area]', 'Lager'); await owner.fill('input[name=frequency_months]', '6'); await owner.fill('input[name=next_due]', day(10));
  await owner.click('button:has-text("Planera rond")'); await owner.locator('text=Ronden är planerad').waitFor();
  if ((await owner.locator('.sr-overdue').innerText()).trim() !== '1') throw new Error('skyddsrond: försenad');
  let t0 = Date.now(); await owner.goto(SR); const first = Date.now() - t0;
  if (!(await text(owner)).includes('Skyddsronder eller arbetsmiljöåtgärder som är försenade')) throw new Error('skyddsrond: att göra-listan');
  t0 = Date.now(); await owner.goto(SR); const second = Date.now() - t0;
  console.log(`  översikten: ${first} ms utan cache, ${second} ms med cache`);
  await owner.goto(SR + '/arbetsmiljo/skyddsronder');
  const rnd = owner.locator('section.sr-round[data-area="Lager"]');
  await rnd.locator('summary:has-text("Registrera genomförd rond")').click();
  const fire = rnd.locator('tr.sr-item[data-key=fire]');
  await fire.locator('select[name=ok_fire]').selectOption('fault'); await fire.locator('input[name=comment_fire]').fill('Brandsläckaren är inte besiktigad');
  await fire.locator('input[name=measure_fire]').fill('Boka besiktning'); await fire.locator('input[name=owner_fire]').fill('VD'); await fire.locator('input[name=due_fire]').fill(day(-14));
  await rnd.locator('button:has-text("Registrera ronden")').click(); await owner.locator('text=Ronden är registrerad').waitFor();
  if ((await owner.locator('.sr-overdue').innerText()).trim() !== '0' || (await owner.locator('.sr-held').innerText()).trim() !== '1' || !(await owner.locator('section.sr-round[data-area="Lager"]').innerText()).includes('1 brister')) throw new Error('skyddsrond: registrerad ' + (await text(owner)).slice(0, 600));
  await owner.goto(SR + '/arbetsmiljo'); if (!(await text(owner)).includes('Brand: Brandsläckaren är inte besiktigad')) throw new Error('skyddsrond: åtgärd i handlingsplanen');
  await owner.goto(SR); if ((await text(owner)).includes('Skyddsronder eller arbetsmiljöåtgärder som är försenade')) throw new Error('skyddsrond: att göra-listan uppdateras direkt');
  log('Del 1–2: skyddsrond med checklista, brist blir åtgärd i handlingsplanen och att göra-listan (cachad) uppdateras direkt när ronden registreras');

  // ── Del 3: försäkringsvärden ──
  const IV = await newCompany('Försäkrade AB', '560720000');
  await owner.goto(IV + '/it-utrustning'); await owner.selectOption('select[name=kind]', 'laptop'); await owner.fill('input[name=name]', 'Bärbar dator');
  await owner.fill('input[name=cost]', '50000'); await owner.click('button:has-text("Spara utrustning")'); await owner.waitForURL(/ok=/);
  await owner.goto(IV + '/forsakringar/varden');
  if ((await owner.locator('tr.iv-row[data-covers=inventarier]').getAttribute('data-state')) !== 'missing') throw new Error('försäkring: saknas ' + (await text(owner)).slice(0, 600));
  await owner.goto(IV + '/forsakringar');
  await owner.fill('input[name=kind]', 'Företagsförsäkring'); await owner.fill('input[name=insurer]', 'Trygga Försäkringar'); await owner.fill('input[name=premium]', '6000');
  await owner.fill('input[name=end_date]', day(-30)); await owner.click('button:has-text("Spara försäkring")'); await owner.waitForURL(/ok=/);
  await owner.goto(IV + '/forsakringar/varden');
  const pol = owner.locator('tr.iv-policy[data-kind="Företagsförsäkring"]');
  await pol.locator('select[name=covers]').selectOption('inventarier'); await pol.locator('input[name=insured_amount]').fill('30000'); await pol.locator('button:has-text("Spara")').click(); await owner.locator('text=Försäkringsbeloppet är sparat').waitFor();
  const inv = owner.locator('tr.iv-row[data-covers=inventarier]');
  if ((await inv.getAttribute('data-state')) !== 'under' || !(await inv.innerText()).includes('Underförsäkrat 20 000,00') || !(await owner.locator('.iv-renewals').innerText()).includes('Trygga Försäkringar')) throw new Error('försäkring: underförsäkrad och förnyelse ' + (await text(owner)).slice(0, 800));
  log('Del 3: försäkringsvärden – saknad försäkring, underförsäkring mot IT-utrustningen och förnyelse inom 60 dagar');

  // ── Del 4: valutakurslarm ──
  const FX = await newCompany('Exportbolaget AB', '560730000');
  await owner.goto(FX + '/kunder'); await owner.fill('input[name=name]', 'Berlin GmbH'); await owner.fill('input[name=country]', 'DE'); await owner.fill('input[name=vat_number]', 'DE123456789');
  await owner.check('input[name=reverse_charge]'); await owner.selectOption('select[name=currency]', 'EUR'); await owner.click('button:has-text("Spara kund")'); await owner.waitForURL(/ok=/);
  if (Number(day(5).slice(0, 4)) < YEAR) await addFy(FX, YEAR - 1);
  await owner.goto(FX + '/fakturor/ny'); await owner.selectOption('select[name=customer_id]', { label: 'Berlin GmbH' });
  await owner.fill('input[name=invoice_date]', day(5)); await owner.fill('input[name=exchange_rate]', '11,50');
  { const r = owner.locator('tbody tr').first(); await r.locator('td:nth-child(1) input').fill('Consulting'); await r.locator('td:nth-child(2) input').fill('10'); await r.locator('td:nth-child(4) input').fill('100'); }
  await owner.click('button:has-text("Spara utkast")'); await owner.waitForURL(/fakturor\/\d+\?ok/); await owner.click('button:has-text("Bokför faktura")'); await owner.waitForURL(/ok=/);
  const cron = await owner.request.get(`${BASE}/api/cron/daily`, { headers: { authorization: 'Bearer testcron' } });
  if (cron.status() !== 200 || !('valutakurslarm' in (await cron.json()))) throw new Error('valuta: daglig körning');
  await owner.goto(FX + '/valutaexponering/larm');
  const eur = owner.locator('tr.fa-row[data-currency=EUR]');
  if (num(await eur.locator('.fa-result').innerText()) !== -500 || !(await eur.innerText()).includes('Riksbanken')) throw new Error('valuta: orealiserad förlust ' + (await text(owner)).slice(0, 800));
  await owner.selectOption('select[name=currency]', 'ALL'); await owner.fill('input[name=limit]', '400'); await owner.click('button:has-text("Spara gräns")'); await owner.locator('text=Gränsen är sparad').waitFor();
  if ((await owner.locator('.fa-open').innerText()).trim() !== '1') throw new Error('valuta: larm');
  await owner.goto(FX); if (!(await text(owner)).includes('Valutakursförlust över din gräns')) throw new Error('valuta: att göra-listan');
  await owner.goto(FX + '/valutaexponering/larm'); await owner.selectOption('select[name=currency]', 'ALL'); await owner.fill('input[name=limit]', '600'); await owner.click('button:has-text("Spara gräns")'); await owner.locator('text=Gränsen är sparad').waitFor();
  if ((await owner.locator('.fa-open').innerText()).trim() !== '0') throw new Error('valuta: larmet hävs');
  log('Del 4: valutakurslarm – dagens kurs från Riksbanken, orealiserad förlust 500 kr, larm över gränsen och hävt larm');

  // ── Del 5: resepolicy ──
  const TP = await newCompany('Resebolaget AB', '560740000');
  await addEmp(TP, 'Anna', 'Andersson', '19800101-1231', { employment_start: `${YEAR - 3}-01-01` });
  await owner.goto(TP + '/moduler'); await owner.locator('.card:has(h2:text-is("Utlägg och reseräkningar")) button:has-text("Aktivera")').click(); await owner.waitForURL(/ok=/);
  await owner.goto(TP + '/m/utlagg'); await owner.selectOption('select[name=employee_id]', { label: 'Anna Andersson' }); await owner.fill('input[name=title]', 'Mässa Göteborg');
  await owner.click('button:text-is("Skapa")'); await owner.waitForURL(/ok=/);
  const claimUrl = owner.url().split('?')[0];
  const addReceipt = async (cat, amount, desc) => {
    await owner.goto(claimUrl); const f = owner.locator('form:has(button:has-text("Lägg till kvitto"))');
    await f.locator('select[name=category]').selectOption(cat); await f.locator('input[name=amount]').fill(amount); await f.locator('input[name=description]').fill(desc);
    await f.locator('input[name=file]').setInputFiles({ name: 'kvitto.png', mimeType: 'image/png', buffer: Buffer.from('89504e470d0a1a0a', 'hex') });
    await f.locator('button').click(); await owner.waitForURL(/ok=/);
  };
  await addReceipt('hotell', '3600', 'Hotell Göteborg 2 nätter'); await addReceipt('kontor', '400', 'Lunch med vin');
  await owner.goto(claimUrl); await owner.click('button:has-text("Skicka in för attest")'); await owner.waitForURL(/ok=/);
  const flags = owner.locator('.tp-flags li.tp-flag');
  if ((await flags.count()) !== 2 || !(await owner.locator('.tp-flags').innerText()).includes('hotell')) throw new Error('resepolicy: avvikelser vid attest ' + (await text(owner)).slice(0, 1000));
  await owner.goto(TP + '/resepolicy');
  if ((await owner.locator('tr.tp-row[data-employee="Anna Andersson"] .tp-count').innerText()).trim() !== '2') throw new Error('resepolicy: sammanställning');
  await owner.fill('input[name=max_1]', '2000'); await owner.fill('input[name=forbidden_words]', 'sprit'); await owner.click('button:has-text("Spara resepolicy")'); await owner.locator('text=Resepolicyn är sparad').waitFor();
  if (await owner.locator('tr.tp-row[data-employee="Anna Andersson"]').count()) throw new Error('resepolicy: ändrad policy');
  log('Del 5: resepolicy – hotell över gränsen per natt och alkohol flaggas för den som attesterar och sammanställs per anställd');

  //@@NEXT@@
  await browser.close(); mailServer.close(); viesServer.close(); fxServer.close();
  console.log('Omgång 49: alla steg gick igenom');
})().catch((e) => { console.error(e); process.exit(1); });
