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

  // ── Del 1: medarbetarsamtal ──
  const RV = await newCompany('Samtalsbolaget AB', '560560000');
  await addEmp(RV, 'Anna', 'Andersson', '19800101-1231', { employment_start: `${YEAR - 3}-01-01` });
  await owner.goto(RV + '/lon/samtal');
  if ((await owner.locator('tr.rv-emp[data-name="Anna Andersson"]').getAttribute('data-status')) !== 'overdue' || (await owner.locator('.rv-overdue').innerText()).trim() !== '1') throw new Error('samtal: förfallet utan samtal ' + (await text(owner)).slice(0, 600));
  await owner.goto(RV); if (!(await text(owner)).includes('Medarbetarsamtal som är förfallna')) throw new Error('samtal: att göra-listan');
  await owner.goto(RV + '/lon/samtal');
  await owner.fill('form:has(button:has-text("Planera samtal")) input[name=planned_on]', day(0)); await owner.click('button:has-text("Planera samtal")'); await owner.locator('text=Samtalet är planerat').waitFor();
  if ((await owner.locator('tr.rv-emp[data-name="Anna Andersson"]').getAttribute('data-status')) !== 'due') throw new Error('samtal: planerat');
  const pl = owner.locator('section.rv-planned[data-name="Anna Andersson"]');
  await pl.locator('textarea[name=notes]').fill('Trivs bra, vill lära sig truck'); await pl.locator('input[name=goal_1]').fill('Ta truckkort'); await pl.locator('input[name=due_1]').fill(day(-10));
  await pl.locator('button:has-text("Registrera samtalet")').click(); await owner.locator('text=Samtalet är registrerat').waitFor();
  if ((await owner.locator('tr.rv-emp[data-name="Anna Andersson"]').getAttribute('data-status')) !== 'ok' || (await owner.locator('.rv-held').innerText()).trim() !== '1 av 1' || (await owner.locator('.rv-goals-due').innerText()).trim() !== '1') throw new Error('samtal: hållet ' + (await text(owner)).slice(0, 800));
  const goal = owner.locator('li.rv-goal[data-title="Ta truckkort"]');
  await goal.locator('select[name=status]').selectOption('met'); await goal.locator('input[name=note]').fill('Klart i maj'); await goal.locator('button:has-text("Följ upp")').click(); await owner.locator('text=Målet är uppföljt').waitFor();
  if ((await owner.locator('li.rv-goal[data-title="Ta truckkort"]').getAttribute('data-status')) !== 'met' || (await owner.locator('.rv-goals-due').innerText()).trim() !== '0') throw new Error('samtal: målet uppföljt');
  log('Del 1: medarbetarsamtal – förfallet, planerat, hållet med mål och uppföljning, på att göra-listan');

  // ── Del 2: checklistor när någon börjar eller slutar ──
  const CL = await newCompany('Checklistan AB', '560570000');
  await addEmp(CL, 'Bo', 'Berg', '19850202-2349', { employment_start: day(0) });
  await addEmp(CL, 'Cia', 'Carlsson', '19811218-9876', { employment_start: `${YEAR - 5}-01-01`, employment_end: day(-20) });
  await owner.goto(CL + '/lon/checklistor');
  const bo = owner.locator('section.cl-list[data-employee="Bo Berg"][data-kind=start]');
  const done = async (sec, key) => (await sec.locator(`li.cl-item[data-key=${key}]`).getAttribute('data-done')) === '1';
  if (!(await done(bo, 'tax')) || (await done(bo, 'bank')) || (await done(bo, 'contract'))) throw new Error('checklista: startpunkter ' + await bo.innerText());
  await bo.locator('li.cl-item[data-key=contract] button:has-text("Klar")').click(); await owner.locator('text=Checklistan är uppdaterad').waitFor();
  if (!(await done(owner.locator('section.cl-list[data-employee="Bo Berg"][data-kind=start]'), 'contract'))) throw new Error('checklista: avbockad');
  const cia = owner.locator('section.cl-list[data-employee="Cia Carlsson"][data-kind=end]');
  if (!(await done(cia, 'equipment_return')) || !(await done(cia, 'access_removed')) || (await done(cia, 'final_pay'))) throw new Error('checklista: slutpunkter ' + await cia.innerText());
  if ((await owner.locator('.cl-open').innerText()).trim() !== '2') throw new Error('checklista: öppna');
  await owner.goto(CL); if (!(await text(owner)).includes('Checklistor för nya eller avslutade anställningar')) throw new Error('checklista: att göra-listan');
  log('Del 2: checklistor för start och slut med automatiska kontroller mot registren och avbockning');

  // ── Del 3: kundkohorter och livstidsvärde ──
  const CO = await newCompany('Kohortbolaget AB', '560580000');
  for (const y of new Set([day(400), day(300)].map((d) => Number(d.slice(0, 4))))) if (y < YEAR) await addFy(CO, y);
  for (const n of ['A Kund AB', 'B Kund AB', 'C Kund AB']) { await owner.goto(CO + '/kunder'); await owner.fill('input[name=name]', n); await owner.click('button:has-text("Spara kund")'); await owner.waitForURL(/ok=/); }
  await invoice(CO, 'A Kund AB', 10000, day(400)); await invoice(CO, 'A Kund AB', 10000, day(300));
  await invoice(CO, 'B Kund AB', 5000, day(10)); await invoice(CO, 'C Kund AB', 2000, day(10));
  await owner.goto(CO + '/kunder/kohorter');
  if (num(await owner.locator('.ch-clv').innerText()) !== 9000 || num(await owner.locator('.ch-avg').innerText()) !== 9000) throw new Error('kohorter: livstidsvärde ' + (await text(owner)).slice(0, 600));
  const q = (d) => `${d.slice(0, 4)}-Q${Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1}`;
  if ((await owner.locator(`tr.ch-row[data-quarter="${q(day(10))}"] td`).nth(1).innerText()).trim() !== '2') throw new Error('kohorter: kohorten');
  if (!(await owner.locator('tr.ch-lost[data-name="A Kund AB"]').count())) throw new Error('kohorter: värdefull kund som slutat köpa');
  log('Del 3: kundkohorter per startkvartal, livstidsvärde och värdefull kund som slutat köpa');

  // ── Del 4: mål för nyckeltal ──
  const KT = await newCompany('Målbolaget AB', '560590000');
  const pm = new Date(Date.UTC(YEAR, MONTH - 2, 15)).toISOString().slice(0, 10);
  if (Number(pm.slice(0, 4)) < YEAR) await addFy(KT, YEAR - 1);
  await voucher(KT, 'Försäljning förra månaden', [[1930, 125000], [3001, -100000], [2611, -25000]], pm);
  const setT = async (metric, v) => { await owner.goto(KT + '/nyckeltal/mal'); await owner.selectOption('select[name=metric]', metric); await owner.fill('input[name=target]', v); await owner.click('button:has-text("Spara mål")'); await owner.locator('text=Målet är sparat').waitFor(); };
  await setT('revenue', '50000'); await setT('gross', '40'); await setT('cash', '1000000');
  await owner.goto(KT + '/nyckeltal/mal');
  const lightOf = async (m) => owner.locator(`tr.kt-row[data-metric=${m}]`).getAttribute('data-light');
  if ((await lightOf('revenue')) !== 'green' || (await lightOf('gross')) !== 'green' || (await lightOf('cash')) !== 'red') throw new Error('mål: trafikljus ' + (await text(owner)).slice(0, 800));
  if (!(await owner.locator('.kt-reds').innerText()).includes('Likvida medel')) throw new Error('mål: rött två månader i rad');
  await owner.goto(KT);
  if (!(await text(owner)).includes('Nyckeltal rött två månader i rad') || (await owner.locator('.dash-target[data-metric=revenue]').getAttribute('data-light')) !== 'green') throw new Error('mål: översikten');
  log('Del 4: mål för nyckeltal med trafikljus per månad, rött två månader i rad på att göra-listan och på översikten');

  // ── Del 5: prisutveckling hos leverantörer ──
  const PT = await newCompany('Inköparen AB', '560600000');
  for (const y of new Set([day(500), day(400), day(200), day(100)].map((d) => Number(d.slice(0, 4))))) if (y < YEAR) await addFy(PT, y);
  for (const n of ['Dyr Leverantör AB', 'Stabil AB']) { await owner.goto(PT + '/leverantorer'); await owner.fill('input[name=name]', n); await owner.click('button:has-text("Spara leverantör")'); await owner.waitForURL(/ok=/); }
  let invNo = 1;
  const supInv = async (sup, d, amount, account) => {
    await owner.goto(PT + '/leverantorsfakturor/ny');
    await owner.selectOption('select[name=supplier_id]', { label: sup });
    await owner.fill('input[name=invoice_number]', `P-${invNo++}`); await owner.fill('input[name=invoice_date]', d); await owner.fill('input[name=due_date]', d);
    await owner.fill('input[name=total]', amount); await owner.locator('input[name=total]').blur(); await owner.fill('input[name=vat]', '0');
    await owner.fill('input[name=account_0]', account); await owner.fill('input[name=amount_0]', amount);
    await owner.click('button:has-text("Registrera och bokför")'); await owner.waitForURL(/ok=/);
  };
  for (const [d, a, b] of [[day(500), '10000', '1000'], [day(400), '10000', '1000'], [day(200), '11000', '1010'], [day(100), '11000', '1010']]) { await supInv('Dyr Leverantör AB', d, a, '5010'); await supInv('Stabil AB', d, b, '6212'); }
  await owner.goto(PT + '/leverantorer/prisutveckling');
  const dyr = owner.locator('tr.pt-row[data-supplier="Dyr Leverantör AB"]');
  if ((await dyr.getAttribute('data-above')) !== '1' || num((await dyr.locator('.pt-change').innerText()).replace('%', '')) !== 10 || (await owner.locator('tr.pt-row[data-supplier="Stabil AB"]').getAttribute('data-above')) !== '0') throw new Error('prisutveckling: höjningar ' + (await text(owner)).slice(0, 800));
  if (num(await owner.locator('.pt-extra').innerText()) !== 1600) throw new Error('prisutveckling: extra kostnad ' + await owner.locator('.pt-extra').innerText());
  await dyr.locator('button:has-text("Omförhandla")').click(); await owner.locator('text=Omförhandlingen är tillagd i besparingsprogrammet').waitFor();
  if (!(await owner.locator('tr.pt-row[data-supplier="Dyr Leverantör AB"] .badge:has-text("Omförhandlas")').count())) throw new Error('prisutveckling: markerad');
  await owner.goto(PT + '/besparingar');
  if (!(await owner.locator('tr.sv-action').first().innerText()).includes('Omförhandla priset med Dyr Leverantör AB')) throw new Error('prisutveckling: åtgärden i besparingsprogrammet');
  await owner.goto(PT + '/leverantorer/prisutveckling'); await owner.fill('input[name=inflation_pct]', '12'); await owner.click('button:has-text("Spara inflation")'); await owner.locator('text=Inflationen är sparad').waitFor();
  if ((await owner.locator('.pt-above').innerText()).trim() !== '0') throw new Error('prisutveckling: under inflationen');
  log('Del 5: prisutveckling per leverantör mot inflationen, extra årskostnad och omförhandling i besparingsprogrammet');

  //@@NEXT@@
  await browser.close(); mailServer.close(); viesServer.close();
  console.log('Omgång 46: alla steg gick igenom');
})().catch((e) => { console.error(e); process.exit(1); });
