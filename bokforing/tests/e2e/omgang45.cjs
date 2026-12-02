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

  // ── Del 2: kundundersökning (NPS) ──
  const NP = await newCompany('Enkätbolaget AB', '560520000');
  await owner.goto(NP + '/kunder'); await owner.fill('input[name=name]', 'Gnällig Kund AB'); await owner.fill('input[name=email]', 'kund@example.com');
  await owner.click('button:has-text("Spara kund")'); await owner.waitForURL(/ok=/);
  await owner.goto(NP + '/kunder/nps');
  await owner.click('button:has-text("Skicka enkät")'); await owner.locator('text=Enkäten är skickad').waitFor();
  const npsToken = (await text(owner)).match(/\/enkat\/([A-Za-z0-9_-]{20,64})/)[1];
  const survey = await browser.newPage();
  await survey.goto(BASE + '/enkat/' + npsToken);
  await survey.locator('input[name=score][value="4"]').check(); await survey.fill('textarea[name=comment]', 'För långa svarstider');
  await survey.click('button:has-text("Skicka")'); await survey.locator('text=Tack för ditt svar').waitFor();
  await survey.goto(BASE + '/enkat/' + npsToken); await survey.locator('.nps-thanks').waitFor();
  await survey.close();
  await owner.goto(NP + '/kunder/nps');
  if ((await owner.locator('.nps-value').innerText()).trim() !== '-100' || (await owner.locator('.nps-open').innerText()).trim() !== '1') throw new Error('nps: kritiker ' + (await text(owner)).slice(0, 500));
  await owner.goto(NP); if (!(await text(owner)).includes('Missnöjda kunder att följa upp')) throw new Error('nps: att göra-listan');
  await owner.goto(NP + '/kunder/nps');
  await owner.fill('section.nps-detractor input[name=note]', 'Ringde kunden, ny kontaktperson'); await owner.click('button:has-text("Registrera uppföljning")'); await owner.locator('text=Uppföljningen är registrerad').waitFor();
  if ((await owner.locator('.nps-open').innerText()).trim() !== '0') throw new Error('nps: uppföljd');
  log('Del 2: kundundersökning med publik svarssida, NPS, kritiker på att göra-listan och uppföljning');

  // ── Del 3: avskrivnings- och investeringsprognos ──
  const DF = await newCompany('Prognosinventarier AB', '560530000');
  await owner.goto(DF + '/anlaggningar'); await owner.fill('input[name=name]', 'Server'); await owner.selectOption('select[name=category]', 'datorer');
  await owner.fill('input[name=acquired_on]', day(0)); await owner.fill('input[name=cost]', '36000'); await owner.fill('input[name=life_months]', '36');
  await owner.click('button:has-text("Lägg upp tillgång")'); await owner.locator('text=upplagd i anläggningsregistret').waitFor();
  await owner.goto(DF + '/anlaggningar/prognos');
  if (num(await owner.locator('.df-book').innerText()) !== 36000) throw new Error('prognos: bokfört värde');
  const dfTotals = await owner.locator('tr.df-row .df-total').allInnerTexts();
  const dfSum = dfTotals.reduce((a, x) => a + num(x), 0);
  if (!(dfSum > 34000 && dfSum <= 36000)) throw new Error('prognos: avskrivningar över fem år ' + dfSum);
  await owner.click('button:has-text("För över till budgeten")'); await owner.locator('text=Avskrivningarna är inlagda i budgeten').waitFor();
  log('Del 3: avskrivningsprognos fem år med bokfört värde och överföring till budgeten');

  // ── Del 4: besparingsprogram ──
  const SV = await newCompany('Spara AB', '560540000');
  await voucher(SV, 'Bankavgifter', [[6570, 1500], [1930, -1500]], day(0));
  await voucher(SV, 'Kostnadsränta skattekonto', [[8423, 300], [1930, -300]], day(0));
  await owner.goto(SV + '/besparingar');
  if (num(await owner.locator('.sv-potential').innerText()) !== 1800) throw new Error('besparing: möjlig besparing ' + await owner.locator('.sv-potential').innerText());
  await owner.locator('tr.sv-idea[data-account="6570"] button:has-text("Gör till åtgärd")').click(); await owner.locator('text=Åtgärden är tillagd').waitFor();
  const act = owner.locator('tr.sv-action').first();
  if (!(await act.innerText()).includes('utgångsläge 1 500,00') && !nb(await act.innerText()).includes('utgångsläge1500,00')) throw new Error('besparing: utgångsläge ' + await act.innerText());
  await act.locator('input[name=note]').fill('Bytt bankpaket'); await act.locator('button:has-text("Klar")').click(); await owner.locator('text=Åtgärden är uppdaterad').waitFor();
  if ((await owner.locator('tr.sv-action').first().getAttribute('data-status')) !== 'done') throw new Error('besparing: klar');
  log('Del 4: besparingsprogram med avgifter, åtgärd med utgångsläge och uppföljning');

  // ── Del 5: kompetensmatris ──
  const KM = await newCompany('Lagret AB', '560550000');
  for (const [f, l, pn] of [['Anna', 'Andersson', '19800101-1231'], ['Bo', 'Berg', '19850202-2349']]) {
    await owner.goto(KM + '/lon/anstallda');
    await owner.fill('input[name=first_name]', f); await owner.fill('input[name=last_name]', l);
    await owner.fill('input[name=personal_number]', pn); await owner.fill('input[name=monthly_salary]', '30000'); await owner.fill('input[name=tax_table]', '32');
    await owner.click('form:has(input[name=first_name]) button:has-text("Spara")'); await owner.waitForURL(/ok=/);
  }
  const km = async (btn, fill) => { await owner.goto(KM + '/lon/kompetens'); const f = owner.locator(`form:has(button:has-text("${btn}"))`).first(); await fill(f); await f.locator('button').click(); await owner.waitForURL(/ok=/); };
  await km('Lägg till', async (f) => { await f.locator('input[name=name]').first().fill('Truckkort'); await f.locator('input[name=training_title]').fill('Truckkort A'); });
  await owner.goto(KM + '/lon/kompetens');
  { const f = owner.locator('form:has(input[name=name]):has(button:has-text("Lägg till"))').nth(1); await f.locator('input[name=name]').fill('Lagerarbetare'); await f.locator('button').click(); await owner.waitForURL(/ok=/); }
  await km('Spara krav', async (f) => { await f.locator('select[name=min_level]').selectOption('2'); });
  for (const e of ['Anna Andersson', 'Bo Berg']) await km('Koppla roll', async (f) => { await f.locator('select[name=employee_id]').selectOption({ label: e }); });
  await km('Spara nivå', async (f) => { await f.locator('select[name=employee_id]').selectOption({ label: 'Anna Andersson' }); await f.locator('select[name=level]').selectOption('3'); });
  await owner.goto(KM + '/lon/kompetens');
  if ((await owner.locator('.km-gaps').innerText()).trim() !== '1' || (await owner.locator('.km-singles').innerText()).trim() !== '1') throw new Error('kompetens: lucka och ensamberoende ' + (await text(owner)).slice(0, 600));
  if (!(await owner.locator('.km-gap-list li[data-employee="Bo Berg"]').innerText()).includes('Truckkort')) throw new Error('kompetens: luckan gäller Bo');
  await owner.goto(KM + '/kontinuitetsplan');
  if (!(await owner.locator('.ct-competence li[data-competency="Truckkort"]').innerText()).includes('bara Anna Andersson')) throw new Error('kompetens: kontinuitetsplanen');
  await km('Spara nivå', async (f) => { await f.locator('select[name=employee_id]').selectOption({ label: 'Bo Berg' }); await f.locator('select[name=level]').selectOption('2'); });
  await owner.goto(KM + '/lon/kompetens');
  if ((await owner.locator('.km-gaps').innerText()).trim() !== '0' || (await owner.locator('.km-singles').innerText()).trim() !== '0') throw new Error('kompetens: åtgärdat');
  log('Del 5: kompetensmatris med krav per roll, lucka, ensamberoende i kontinuitetsplanen och åtgärd');

  //@@NEXT@@
  await browser.close(); mailServer.close(); viesServer.close();
  console.log('Omgång 45: alla steg gick igenom');
})().catch((e) => { console.error(e); process.exit(1); });
