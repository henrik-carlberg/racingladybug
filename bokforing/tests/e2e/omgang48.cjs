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

  // ── Del 1: nollpunktsanalys ──
  const NP = await newCompany('Nollpunkten AB', '560660000');
  if (Number(day(1).slice(0, 4)) < YEAR) await addFy(NP, YEAR - 1);
  await voucher(NP, 'Försäljning', [[1930, 125000], [3001, -100000], [2611, -25000]]);
  await voucher(NP, 'Varuinköp', [[4010, 60000], [1930, -60000]]);
  await voucher(NP, 'Hyra', [[5010, 30000], [1930, -30000]]);
  await owner.goto(NP + '/rapporter/nollpunkt');
  if (num(await owner.locator('.be-base .be-point').innerText()) !== 75000 || !(await owner.locator('.be-base .be-safety').innerText()).includes('25 %')) throw new Error('nollpunkt: utfall ' + (await text(owner)).slice(0, 800));
  await owner.goto(NP + '/rapporter/nollpunkt?pris=10');
  if (num(await owner.locator('.be-scenario .be-point').innerText()) !== 66000) throw new Error('nollpunkt: tänk om ' + await owner.locator('.be-scenario').innerText());
  await owner.goto(NP + '/rapporter/nollpunkt');
  const acc = owner.locator('tr.be-account[data-account="4010"]');
  await acc.locator('select[name=kind]').selectOption('fixed'); await acc.locator('button:has-text("Spara")').click(); await owner.locator('text=Kontot är uppdaterat').waitFor();
  if (num(await owner.locator('.be-base .be-point').innerText()) !== 90000 || (await owner.locator('tr.be-account[data-account="4010"]').getAttribute('data-kind')) !== 'fixed') throw new Error('nollpunkt: konto som fast');
  log('Del 1: nollpunktsanalys med täckningsgrad, säkerhetsmarginal, tänk om och konto som ändrats till fast kostnad');

  // ── Del 2: påminnelser om tidrapporter ──
  const TR = await newCompany('Tidbolaget AB', '560670000');
  await addEmp(TR, 'Tina', 'Tid', '19800101-1231', { employment_start: `${YEAR - 3}-01-01` });
  await owner.goto(TR + '/kunder'); await owner.fill('input[name=name]', 'Tidkund AB'); await owner.click('button:has-text("Spara kund")'); await owner.waitForURL(/ok=/);
  await owner.goto(TR + '/uppdrag'); await owner.fill('input[name=name]', 'Support'); await owner.selectOption('select[name=billing]', 'hourly');
  await owner.fill('input[name=hourly_rate]', '500'); await owner.fill('textarea[name=activities]', 'Felsökning'); await owner.click('button:has-text("Skapa uppdrag")'); await owner.waitForURL(/ok=|uppdrag\/\d+/);
  await owner.goto(TR + '/installningar');
  const tMail = `tina${Date.now() % 100000}@example.com`;
  await owner.fill('form:has(button:has-text("Skapa inbjudan")) input[name=email]', tMail); await owner.selectOption('select[name=role]', 'employee');
  await owner.selectOption('select[name=employee_id]', { label: 'Tina Tid' }); await owner.click('button:has-text("Skapa inbjudan")');
  const tLink = (await owner.locator('.flash.ok code').textContent({ timeout: 10000 })).trim();
  const tina = await (await browser.newContext()).newPage(); tina.setDefaultTimeout(20000);
  await tina.goto(tLink); await tina.fill('input[name=name]', 'Tina Tid'); await tina.fill('input[name=password]', 'tinaslosen123'); await tina.click('button:has-text("Acceptera")'); await tina.waitForURL(BASE + '/');
  const lastMon = (() => { const d = new Date(Date.now()); d.setUTCHours(12); while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() - 1); d.setUTCDate(d.getUTCDate() - 7); return d.toISOString().slice(0, 10); })();
  if (Number(lastMon.slice(0, 4)) < YEAR) await addFy(TR, YEAR - 1);
  await tina.goto(`${TR}/tid?week=${lastMon}`); await tina.fill('input[name=date]', lastMon);
  await tina.selectOption('select[name=activity_id]', { label: 'Support – Felsökning' }); await tina.fill('input[name=start_time]', '08:00'); await tina.fill('input[name=end_time]', '16:00');
  await tina.fill('input[name=description]', 'Ärenden'); await tina.click('button:has-text("Spara tid")'); await tina.locator('text=Tiden är sparad').waitFor();
  await owner.goto(TR + '/lon/tidrapporter');
  if ((await owner.locator('tr.tr-row[data-name="Tina Tid"]').getAttribute('data-missing')) !== '1') throw new Error('tidrapport: saknad tid ' + (await text(owner)).slice(0, 800));
  await owner.click('button:has-text("Skicka påminnelser nu")'); await owner.locator('text=1 påminnelser är skickade').waitFor();
  if ((await owner.locator('tr.tr-row[data-name="Tina Tid"]').getAttribute('data-reminded')) !== '1') throw new Error('tidrapport: påmind');
  await owner.click('button:has-text("Skicka påminnelser nu")'); await owner.locator('text=Alla som saknar tid är redan påminda').waitFor();
  await owner.goto(TR); if (!(await text(owner)).includes('saknar tidrapport för förra veckan')) throw new Error('tidrapport: att göra-listan');
  log('Del 2: tidrapporter – saknad tid förra veckan, påminnelse en gång per vecka och på att göra-listan');

  // ── Del 3: personalnyckeltal ──
  const HF = await newCompany('Personalen AB', '560680000');
  await addEmp(HF, 'Anna', 'Andersson', '19800101-1231', { employment_start: `${YEAR - 3}-01-01` });
  await addEmp(HF, 'Bo', 'Berg', '19850202-2349', { employment_start: `${YEAR - 2}-01-01`, employment_end: day(0) });
  await voucher(HF, 'Försäljning', [[1930, 125000], [3001, -100000], [2611, -25000]], day(0));
  await voucher(HF, 'Löner', [[7210, 30000], [1930, -30000]], day(0));
  await owner.goto(HF + '/lon/personalnyckeltal');
  const cell = async (key) => (await owner.locator(`tr.hr-row[data-key=${key}] td[data-year="${YEAR}"]`).innerText()).trim();
  if ((await cell('leavers')) !== '1' || (await cell('headcount')) !== '2' || (await cell('share')) !== '30 %') throw new Error('personalnyckeltal: ' + (await text(owner)).slice(0, 800));
  log('Del 3: personalnyckeltal med anställda, avgångar och personalkostnadens andel av omsättningen');

  // ── Del 4: flerårsplan ──
  const FP = await newCompany('Planbolaget AB', '560690000');
  if (Number(day(1).slice(0, 4)) < YEAR) await addFy(FP, YEAR - 1);
  await voucher(FP, 'Försäljning', [[1930, 125000], [3001, -100000], [2611, -25000]]);
  await voucher(FP, 'Varuinköp', [[4010, 40000], [1930, -40000]]);
  await voucher(FP, 'Hyra', [[5010, 10000], [1930, -10000]]);
  const savePlan = async (name, growth1) => {
    await owner.goto(FP + '/rapporter/flerarsplan');
    await owner.fill('input[name=name]', name); await owner.fill('input[name=growth_1]', growth1);
    await owner.click('button:has-text("Spara scenario")'); await owner.locator('text=Scenariot är sparat').waitFor();
  };
  await savePlan('Bas', '5');
  const ebit1 = async () => num(await owner.locator('tr.my-row[data-key=ebit] td.num').first().innerText());
  if ((await ebit1()) !== 52800) throw new Error('flerårsplan: rörelseresultat år 1 ' + (await text(owner)).slice(0, 1200));
  await savePlan('Tillväxt', '20');
  if ((await ebit1()) !== 61800 || (await owner.locator('tr.my-compare').count()) !== 2) throw new Error('flerårsplan: scenario och jämförelse');
  log('Del 4: flerårsplan från senaste årets utfall, två scenarier och jämförelse av rörelseresultatet');

  // ── Del 5: nycklar och passerkort ──
  const KY = await newCompany('Nyckelbolaget AB', '560700000');
  await addEmp(KY, 'Eva', 'Ek', '19811218-9876', { employment_start: `${YEAR - 5}-01-01`, employment_end: day(1) });
  await owner.goto(KY + '/nycklar'); await owner.selectOption('select[name=kind]', 'key'); await owner.fill('input[name=label]', 'Huvudentré'); await owner.fill('input[name=serial]', 'N-12');
  await owner.click('button:has-text("Lägg till")'); await owner.locator('text=Nyckeln är tillagd').waitFor();
  await owner.locator('tr.ky-row[data-label="Huvudentré"] button:has-text("Lämna ut")').click(); await owner.locator('text=Nyckeln är utlämnad').waitFor();
  if ((await owner.locator('.ky-flagged').innerText()).trim() !== '1' || !(await owner.locator('tr.ky-row[data-label="Huvudentré"]').innerText()).includes('Ska lämnas tillbaka')) throw new Error('nycklar: flagga ' + (await text(owner)).slice(0, 800));
  await owner.goto(KY); if (!(await text(owner)).includes('Nycklar och passerkort hos anställda som slutat')) throw new Error('nycklar: att göra-listan');
  await owner.goto(KY + '/lon/checklistor');
  const evaEnd = owner.locator('section.cl-list[data-employee="Eva Ek"][data-kind=end] li.cl-item[data-key=keys_return]');
  if ((await evaEnd.getAttribute('data-done')) !== '0') throw new Error('nycklar: slutchecklistan');
  await owner.goto(KY + '/nycklar'); await owner.locator('tr.ky-row[data-label="Huvudentré"] button:has-text("Återlämnad")').click(); await owner.locator('text=Nyckeln är återlämnad').waitFor();
  if ((await owner.locator('.ky-flagged').innerText()).trim() !== '0') throw new Error('nycklar: återlämnad');
  await owner.goto(KY + '/lon/checklistor');
  if ((await owner.locator('section.cl-list[data-employee="Eva Ek"][data-kind=end] li.cl-item[data-key=keys_return]').getAttribute('data-done')) !== '1') throw new Error('nycklar: punkten avklarad');
  log('Del 5: nycklar och passerkort – utlämning, flagga för anställd som slutat, slutchecklistan och återlämning');

  //@@NEXT@@
  await browser.close(); mailServer.close(); viesServer.close();
  console.log('Omgång 48: alla steg gick igenom');
})().catch((e) => { console.error(e); process.exit(1); });
