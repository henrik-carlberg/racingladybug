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

  // ── Del 1: arbetstid och vila ──
  const AT = await newCompany('Skiftbolaget AB', '560610000');
  await addEmp(AT, 'Anna', 'Andersson', '19800101-1231', { employment_start: `${YEAR - 3}-01-01` });
  const shift = async (d, s, e) => {
    await owner.goto(AT + `/schema?week=${d}`);
    await owner.selectOption('form:has(button:has-text("Lägg till pass")) select[name=employee_id]', { label: 'Anna Andersson' });
    await owner.fill('form:has(button:has-text("Lägg till pass")) input[name=date]', d); await owner.fill('form:has(button:has-text("Lägg till pass")) input[name=start]', s); await owner.fill('form:has(button:has-text("Lägg till pass")) input[name=end]', e);
    await owner.click('button:has-text("Lägg till pass")'); await owner.waitForURL(/(ok|error)=/);
  };
  if (Number(day(3).slice(0, 4)) < YEAR) await addFy(AT, YEAR - 1);
  await shift(day(3), '14:00', '23:00'); await shift(day(2), '06:00', '14:00');
  await owner.goto(AT + '/lon/arbetstid');
  const wt = owner.locator('tr.wt-row[data-name="Anna Andersson"]');
  if ((await wt.getAttribute('data-flagged')) !== '1' || !(await wt.locator('.wt-rest').innerText()).includes(`${day(2)} (7 h)`)) throw new Error('arbetstid: dygnsvila ' + (await text(owner)).slice(0, 800));
  await owner.goto(AT); if (!(await text(owner)).includes('Arbetstid att se över')) throw new Error('arbetstid: att göra-listan');
  log('Del 1: arbetstid – dygnsvila under 11 timmar mellan två pass i schemat flaggas och syns på att göra-listan');

  // ── Del 2: sjukfrånvaro och rehabilitering ──
  const RH = await newCompany('Rehabbolaget AB', '560620000');
  await addEmp(RH, 'Bo', 'Berg', '19850202-2349', { employment_start: `${YEAR - 3}-01-01` });
  if (Number(day(40).slice(0, 4)) < YEAR) await addFy(RH, YEAR - 1);
  await absence(RH, 'Bo Berg', 'sick', day(40), day(-20));
  await owner.goto(RH + '/lon/rehabilitering');
  if ((await owner.locator('tr.rh-row[data-name="Bo Berg"]').getAttribute('data-needs')) !== '1' || (await owner.locator('.rh-needs').innerText()).trim() !== '1') throw new Error('rehab: signal ' + (await text(owner)).slice(0, 800));
  await owner.goto(RH); if (!(await text(owner)).includes('Sjukfrånvaro som behöver en rehabiliteringsplan')) throw new Error('rehab: att göra-listan');
  await owner.goto(RH + '/lon/rehabilitering');
  const rr = owner.locator('tr.rh-row[data-name="Bo Berg"]');
  await rr.locator('input[name=reason]').fill('Lång sjukskrivning efter operation'); await rr.locator('button:has-text("Upprätta plan")').click(); await owner.locator('text=Planen är upprättad').waitFor();
  const plan = owner.locator('section.rh-plan[data-name="Bo Berg"]');
  await plan.locator('input[name=title]').fill('Avstämningsmöte med Försäkringskassan'); await plan.locator('input[name=owner]').fill('VD'); await plan.locator('input[name=due_date]').fill(day(1));
  await plan.locator('button:has-text("Lägg till åtgärd")').click(); await owner.locator('text=Åtgärden är tillagd').waitFor();
  if ((await owner.locator('.rh-needs').innerText()).trim() !== '0' || (await owner.locator('.rh-due').innerText()).trim() !== '1') throw new Error('rehab: plan och åtgärd');
  await owner.locator('li.rh-action[data-title="Avstämningsmöte med Försäkringskassan"] button:has-text("Klar")').click(); await owner.locator('text=Åtgärden är klar').waitFor();
  if ((await owner.locator('.rh-due').innerText()).trim() !== '0') throw new Error('rehab: åtgärden klar');
  log('Del 2: lång sjukfrånvaro ger signal, rehabiliteringsplan med åtgärd och uppföljning');

  // ── Del 3: semesterplanering ──
  const VP = await newCompany('Sommarbolaget AB', '560630000');
  await addEmp(VP, 'Cia', 'Carlsson', '19811218-9876', { employment_start: `${YEAR - 3}-01-01` });
  await addEmp(VP, 'Dan', 'Dahl', '19800101-1231', { employment_start: `${YEAR - 3}-01-01` });
  const PY = YEAR + (MONTH > 8 ? 1 : 0);
  const jul = (() => { const d = new Date(Date.UTC(PY, 6, 1)); while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1); return (n) => new Date(d.getTime() + n * 864e5).toISOString().slice(0, 10); })();
  await absence(VP, 'Cia Carlsson', 'vacation', jul(0), jul(25));
  await absence(VP, 'Dan Dahl', 'vacation', jul(7), jul(11));
  await owner.goto(VP + '/lon/semesterplanering');
  if ((await owner.locator('tr.vp-row[data-name="Cia Carlsson"]').getAttribute('data-four')) !== '1' || (await owner.locator('tr.vp-row[data-name="Dan Dahl"]').getAttribute('data-four')) !== '0') throw new Error('semester: fyra veckor ' + (await text(owner)).slice(0, 800));
  if ((await owner.locator('.vp-conflicts').innerText()).trim() !== '1' || (await owner.locator(`td.vp-count[data-week="${jul(7)}"]`).innerText()).trim() !== '2') throw new Error('semester: krock');
  await owner.fill('input[name=max_away]', '2'); await owner.click('button:has-text("Spara")'); await owner.locator('text=Inställningen är sparad').waitFor();
  if ((await owner.locator('.vp-conflicts').innerText()).trim() !== '0') throw new Error('semester: två får vara lediga');
  log('Del 3: semesterplanering – fyra veckor i följd, för många lediga samma vecka och gräns per vecka');

  // ── Del 4: avstämning mot saldobesked ──
  const SB = await newCompany('Avstämaren AB', '560640000');
  if (Number(day(30).slice(0, 4)) < YEAR) await addFy(SB, YEAR - 1);
  await owner.goto(SB + '/leverantorer'); await owner.fill('input[name=name]', 'Grossisten AB'); await owner.click('button:has-text("Spara leverantör")'); await owner.waitForURL(/ok=/);
  for (const [no, amt] of [['G-1', '5000'], ['G-2', '3000']]) {
    await owner.goto(SB + '/leverantorsfakturor/ny');
    await owner.selectOption('select[name=supplier_id]', { label: 'Grossisten AB' });
    await owner.fill('input[name=invoice_number]', no); await owner.fill('input[name=invoice_date]', day(30)); await owner.fill('input[name=due_date]', day(0));
    await owner.fill('input[name=total]', amt); await owner.locator('input[name=total]').blur(); await owner.fill('input[name=vat]', '0');
    await owner.fill('input[name=account_0]', '4010'); await owner.fill('input[name=amount_0]', amt);
    await owner.click('button:has-text("Registrera och bokför")'); await owner.waitForURL(/ok=/);
  }
  const stmt = async (lines) => { await owner.goto(SB + '/leverantorer/saldobesked'); await owner.selectOption('select[name=supplier_id]', { label: 'Grossisten AB' }); await owner.fill('textarea[name=lines]', lines); await owner.click('button:has-text("Stäm av")'); await owner.waitForURL(/ok=/); };
  await stmt('Fakturanr;Belopp\nG-1;5 000,00\nG-2;2 500,00\nG-9;1 000,00');
  const ck = owner.locator('section.ss-check').first();
  if ((await ck.getAttribute('data-ok')) !== '0' || !(await ck.locator('.ss-missing-here').innerText()).includes('G-9') || !(await ck.locator('.ss-diff').innerText()).includes('G-2')) throw new Error('saldobesked: avvikelser ' + await ck.innerText());
  await stmt('G-1;5000\nG-2;3000');
  if (!(await text(owner)).includes('Saldobeskedet stämmer med reskontran') || !(await owner.locator('tr.ss-supplier[data-name="Grossisten AB"] .badge.ok').count())) throw new Error('saldobesked: stämmer');
  log('Del 4: saldobesked – faktura som saknas hos oss och belopp som skiljer, därefter avstämt utan avvikelser');

  // ── Del 5: checklistor ihop med HR-modulen ──
  const HR = await newCompany('Personalbolaget AB', '560650000');
  await addEmp(HR, 'Eva', 'Ek', '19811218-9876', { employment_start: `${YEAR - 5}-01-01` });
  await addEmp(HR, 'Frans', 'Falk', '19800101-1231', { employment_start: `${YEAR - 5}-01-01`, employment_end: day(-30) });
  await owner.goto(HR + '/lon/checklistor');
  if ((await owner.locator('section.cl-list[data-employee="Frans Falk"][data-kind=end]').getAttribute('data-source')) !== 'own' || (await owner.locator('section.cl-list[data-employee="Eva Ek"]').count())) throw new Error('hr: egen lista utan HR-modulen');
  await owner.goto(HR + '/moduler'); await owner.locator('.card:has(h2:text-is("HR")) button:has-text("Aktivera")').click(); await owner.waitForURL(/ok=/);
  await owner.goto(HR + '/m/hr/ny/offboarding');
  await owner.selectOption('select[name=employee_id]', { label: 'Eva Ek' }); await owner.fill('input[name=last_day]', day(-30)); await owner.uncheck('input[name=send_document]');
  await owner.click('button:has-text("Starta offboarding")'); await owner.waitForURL(/process\/\d+/);
  await owner.goto(HR + '/lon/checklistor');
  const evaLists = owner.locator('section.cl-list[data-employee="Eva Ek"][data-kind=end]');
  if ((await evaLists.count()) !== 1 || (await evaLists.getAttribute('data-source')) !== 'hr' || !(await evaLists.locator('a:has-text("öppna HR-processen")').count())) throw new Error('hr: HR-processens lista ' + (await text(owner)).slice(0, 800));
  if ((await evaLists.locator('li.cl-item[data-key=equipment_return]').getAttribute('data-done')) !== '1' || (await evaLists.locator('li.cl-item').count()) < 4) throw new Error('hr: kontroller mot registren');
  if ((await owner.locator('section.cl-list[data-employee="Frans Falk"][data-kind=end]').getAttribute('data-source')) !== 'own') throw new Error('hr: egen lista kvar för den utan HR-process');
  log('Del 5: med HR-modulen visas HR-processens checklista med kontrollerna mot registren – ingen dubbel lista');

  //@@NEXT@@
  await browser.close(); mailServer.close(); viesServer.close();
  console.log('Omgång 47: alla steg gick igenom');
})().catch((e) => { console.error(e); process.exit(1); });
