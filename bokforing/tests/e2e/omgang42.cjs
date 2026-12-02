// E2E omgång 42: kovenanter, personalplanering, verifikationsmallar, budgetuppföljning, kundkoncentration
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

  // ── Del 1: lånevillkor och kovenanter ──
  const CV = await newCompany('Kovenant AB', '560210000');
  await voucher(CV, 'Aktiekapital och banklån', [[1930, 500000], [2081, -50000], [2350, -450000]], day(20));
  await voucher(CV, 'Försäljning', [[1930, 200000], [3001, -160000], [2611, -40000]], day(10));
  await voucher(CV, 'Kostnader', [[5010, 60000], [1930, -60000]], day(5));
  await owner.goto(CV + '/finansiering/kovenanter');
  const addCov = async (metric, threshold, lender) => {
    await owner.selectOption('select[name=metric]', metric); await owner.fill('input[name=threshold]', threshold); await owner.fill('input[name=lender]', lender);
    await owner.click('button:has-text("Lägg till")'); await owner.locator(`tr.cv-row[data-metric="${metric}"]`).waitFor().catch(async () => { throw new Error('kovenant: ' + metric + ' ' + (await text(owner)).slice(0, 400)); });
  };
  await addCov('equity_ratio', '25', 'Banken');
  await addCov('min_cash', '500000', 'Banken');
  await addCov('net_debt_ebitda', '3', 'Banken');
  const cvStatus = async (m) => owner.locator(`tr.cv-row[data-metric="${m}"]`).getAttribute('data-status');
  if ((await cvStatus('equity_ratio')) !== 'breach') throw new Error('kovenant: soliditet 23 % mot 25 % ska vara brutet');
  if ((await owner.locator('tr.cv-row[data-metric="equity_ratio"] .cv-value').innerText()).replace(/\s/g, '') !== '23,44%') throw new Error('kovenant: soliditet ' + await owner.locator('tr.cv-row[data-metric="equity_ratio"] .cv-value').innerText());
  if ((await cvStatus('min_cash')) !== 'ok' || (await cvStatus('net_debt_ebitda')) !== 'ok') throw new Error('kovenant: kassa och nettoskuld ska vara uppfyllda');
  await owner.goto(CV); if (!(await text(owner)).includes('Lånevillkor som inte är uppfyllda')) throw new Error('kovenant: att göra-listan');
  await owner.goto(CV + '/finansiering/kovenanter');
  await owner.selectOption('form:has(input[name=signer_name]) select[name=lender]', 'Banken');
  await owner.click('button:has-text("Skapa och skicka för signering")'); await owner.locator('text=Kovenantintyget är skickat för signering').waitFor();
  await owner.locator('.cv-certs a').click(); await owner.waitForURL(/dokument\/\d+/);
  const cvDoc = await text(owner);
  if (!cvDoc.includes('Kovenantintyg') || !cvDoc.includes('Ej uppfyllt')) throw new Error('kovenant: intyget ' + cvDoc.slice(0, 500));
  log('Del 1: kovenanter mot bokföringen, brutet villkor på att göra-listan och kovenantintyg för signering');

  // ── Del 2: personalplanering ──
  const HP = await newCompany('Personalplan AB', '560220000');
  for (const [f, l, pn, sal] of [['Anna', 'Andersson', '19800101-1231', '40000'], ['Bo', 'Berg', '19850202-2349', '30000']]) {
    await owner.goto(HP + '/lon/anstallda');
    await owner.fill('input[name=first_name]', f); await owner.fill('input[name=last_name]', l);
    await owner.fill('input[name=personal_number]', pn); await owner.fill('input[name=monthly_salary]', sal); await owner.fill('input[name=tax_table]', '32');
    await owner.click('form:has(input[name=first_name]) button:has-text("Spara")'); await owner.waitForURL(/ok=/);
  }
  const ymAdd = (n) => { const d = new Date(); const t = d.getFullYear() * 12 + d.getMonth() + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };
  await owner.goto(HP + '/lon/personalplanering');
  const m0 = owner.locator(`tr.hp-row[data-month="${ymAdd(0)}"]`);
  if (num(await m0.locator('.hp-month-total').innerText()) !== 106183.28) throw new Error('personalplan: kostnad för två anställda ' + await m0.innerText());
  const addPlan = async (kind, month, emp, title, amount) => {
    await owner.selectOption('select[name=kind]', kind); await owner.fill('input[name=start_month]', month);
    if (emp) await owner.selectOption('select[name=employee_id]', { label: emp }); else await owner.selectOption('select[name=employee_id]', '');
    await owner.fill('input[name=title]', title); await owner.fill('input[name=amount]', amount);
    await owner.click('button:has-text("Lägg till i planen")'); await owner.locator('text=Förändringen är tillagd i planen').waitFor();
    await owner.goto(HP + '/lon/personalplanering');
  };
  await addPlan('raise', ymAdd(1), 'Anna Andersson', '', '2000');
  await addPlan('hire', ymAdd(2), '', 'Säljare', '35000');
  await addPlan('leave', ymAdd(4), 'Bo Berg', '', '');
  const cnt = async (n) => Number((await owner.locator(`tr.hp-row[data-month="${ymAdd(n)}"] .hp-count`).innerText()).trim());
  if ((await cnt(0)) !== 2 || (await cnt(2)) !== 3 || (await cnt(4)) !== 2) throw new Error('personalplan: antal per månad');
  if (num(await owner.locator(`tr.hp-row[data-month="${ymAdd(0)}"] .hp-delta`).innerText()) !== 0) throw new Error('personalplan: ingen förändring första månaden');
  if (!(num(await owner.locator(`tr.hp-row[data-month="${ymAdd(1)}"] .hp-delta`).innerText()) > 2000)) throw new Error('personalplan: lönehöjningen');
  await owner.click('button:has-text("För över till budget och likviditet")'); await owner.locator('text=Budgeten är uppdaterad för 12 månader').waitFor();
  const r2 = owner.locator(`tr.hp-row[data-month="${ymAdd(2)}"]`);
  if (num(await r2.locator('td').nth(8).innerText()) !== num(await r2.locator('.hp-month-total').innerText())) throw new Error('personalplan: budgeten ska motsvara planen');
  log('Del 2: personalplanering med nyanställning, avgång och lönerevision, kostnad och överföring till budget');

  // ── Del 3: verifikationsmallar och återkommande verifikationer ──
  const VT = await newCompany('Mallbolaget AB', '560230000');
  const newTpl = async (o) => {
    await owner.goto(VT + '/verifikationer/mallar');
    const f = owner.locator('form:has(button:has-text("Spara mall"))');
    await f.locator('input[name=name]').fill(o.name); await f.locator('input[name=description]').fill(o.desc); await f.locator('select[name=mode]').selectOption(o.mode);
    for (let i = 0; i < o.lines.length; i++) { await f.locator(`input[name=account_${i}]`).fill(String(o.lines[i][0])); await f.locator(`input[name=amount_${i}]`).fill(String(o.lines[i][1])); }
    await f.locator('select[name=frequency]').selectOption(o.freq); await f.locator('input[name=next_date]').fill(o.first);
    if (o.base) await f.locator('input[name=base_amount]').fill(o.base);
    if (o.auto) await f.locator('input[name=auto_book]').check();
    await f.locator('button').click(); await owner.locator('text=Mallen är sparad').waitFor();
  };
  await newTpl({ name: 'Hyra', desc: 'Lokalhyra', mode: 'fixed', lines: [[5010, 15000], [1930, -15000]], freq: 'monthly', first: day(40) });
  await newTpl({ name: 'Telefoni', desc: 'Telefonabonnemang', mode: 'percent', lines: [[6212, 80], [2641, 20], [2440, -100]], freq: 'monthly', first: day(3), base: '1000', auto: true });
  const cron = await fetch(`${BASE}/api/cron/daily`, { headers: { Authorization: 'Bearer testcron' } });
  if (cron.status !== 200) throw new Error('mallar: dagligt jobb ' + cron.status);
  await owner.goto(VT + '/verifikationer/mallar');
  if ((await owner.locator('tr.vt-run[data-name="Hyra"]').count()) !== 2) throw new Error('mallar: två hyresutkast väntades ' + (await text(owner)).slice(0, 600));
  if ((await owner.locator('table.vt-history tr[data-status="booked"]').count()) !== 1) throw new Error('mallar: telefonin ska vara bokförd automatiskt');
  await owner.goto(VT); if (!(await text(owner)).includes('Återkommande verifikationer att bekräfta')) throw new Error('mallar: att göra-listan');
  await owner.goto(VT + '/verifikationer/mallar');
  await owner.locator('tr.vt-run[data-name="Hyra"] button:has-text("Bokför")').first().click(); await owner.locator('text=Verifikationen är bokförd').waitFor();
  await owner.locator('tr.vt-run[data-name="Hyra"] button:has-text("Hoppa över")').first().click(); await owner.locator('text=Tillfället är hoppat över').waitFor();
  if (await owner.locator('tr.vt-run').count()) throw new Error('mallar: inga utkast kvar');
  await owner.locator('table.vt-history a').first().click(); await owner.waitForURL(/verifikationer\/\d+/);
  const vtv = await text(owner);
  if (!(vtv.includes('Telefonabonnemang') || vtv.includes('Lokalhyra'))) throw new Error('mallar: verifikationen');
  await owner.fill('form.vt-save input[name=name]', 'Kopia av verifikation'); await owner.click('form.vt-save button'); await owner.locator('text=Mallen är sparad').waitFor();
  await owner.locator('section.vt-template[data-name="Kopia av verifikation"]').waitFor();
  await owner.locator('section.vt-template[data-name="Telefoni"] input[name=base_amount]').first().fill('500');
  await owner.locator('section.vt-template[data-name="Telefoni"] button:has-text("Bokför nu")').click(); await owner.waitForURL(/verifikationer\/\d+\?ok/);
  const tel = await text(owner);
  if (!tel.includes('400,00') || !tel.includes('100,00') || !tel.includes('500,00')) throw new Error('mallar: procentmall på 500 kr ' + tel.slice(0, 600));
  log('Del 3: verifikationsmallar, återkommande utkast och automatisk bokföring, bekräfta, hoppa över och mall från verifikation');

  // ── Del 4: budgetuppföljning med avvikelseförklaringar ──
  const BF = await newCompany('Budgetbolaget AB', '560240000');
  for (const [acc, amt] of [[3001, '120000'], [5010, '12000']]) {
    await owner.goto(BF + `/rapporter/budget?year=${YEAR}`);
    await owner.fill('input[name=new_account]', String(acc)); await owner.fill('input[name=new_amount]', amt);
    await owner.click('button:has-text("Spara budget")'); await owner.waitForURL(/ok=/);
  }
  const thisMonth = day(0).slice(0, 7);
  await voucher(BF, 'Försäljning', [[1930, 18750], [3001, -15000], [2611, -3750]], day(0));
  await voucher(BF, 'Lokalkostnad', [[5010, 10000], [1930, -10000]], day(0));
  await owner.goto(BF + `/rapporter/budget/uppfoljning?period=${thisMonth}`);
  await owner.fill('input[name=threshold_amount]', '1000'); await owner.click('button:has-text("Spara tröskel")'); await owner.locator('text=Tröskeln är sparad').waitFor();
  await owner.goto(BF + `/rapporter/budget/uppfoljning?period=${thisMonth}`);
  if ((await owner.locator('.bf-flagged').innerText()).trim() !== '2' || (await owner.locator('.bf-missing').innerText()).trim() !== '2') throw new Error('budgetuppföljning: två flaggade utan förklaring ' + (await text(owner)).slice(0, 600));
  const r5010 = owner.locator('tr.bf-row[data-account="5010"]');
  await r5010.locator('input[name=explanation]').fill('Engångskostnad för flytt'); await r5010.locator('input[name=action]').fill('Ingen – budgeten hålls över året');
  await r5010.locator('select[name=responsible_id]').selectOption({ index: 1 });
  await r5010.locator('button:has-text("Spara")').click(); await owner.locator('text=Förklaringen är sparad').waitFor();
  if ((await owner.locator('.bf-missing').innerText()).trim() !== '1') throw new Error('budgetuppföljning: en saknad förklaring');
  if ((await owner.locator('tr.bf-row[data-account="5010"] input[name=explanation]').inputValue()) !== 'Engångskostnad för flytt') throw new Error('budgetuppföljning: förklaringen sparad');
  await owner.goto(BF + '/styrelsepaket');
  { const f = owner.locator('form.bp-new'); await f.locator('select[name=kind]').selectOption('custom'); await f.locator('input[name=from]').fill(`${thisMonth}-01`); await f.locator('input[name=to]').fill(day(0));
    await f.locator('button').click(); await owner.locator('text=Styrelsepaketet för').waitFor(); }
  await owner.goto(BF + '/styrelsepaket');
  if (!(await owner.locator('.bp-package').first().locator('.bp-variances').innerText()).includes('Engångskostnad för flytt')) throw new Error('budgetuppföljning: förklaringen i styrelsepaketet');
  log('Del 4: budgetuppföljning med tröskel, förklaring, åtgärd och ansvarig, och förklaringarna i styrelsepaketet');

  // ── Del 5: kundkoncentration och beroenderisk ──
  const KC = await newCompany('Koncentration AB', '560250000');
  for (const [n, amt] of [['Storkund AB', 60000], ['Mellankund AB', 30000], ['Småkund AB', 10000]]) {
    await owner.goto(KC + '/kunder'); await owner.fill('input[name=name]', n); await owner.click('button:has-text("Spara kund")'); await owner.waitForURL(/ok=/);
    await invoice(KC, n, amt, day(5));
  }
  await owner.goto(KC + '/kunder/koncentration');
  if ((await owner.locator('.kc-level').getAttribute('data-level')) !== 'high') throw new Error('koncentration: högt beroende');
  if ((await owner.locator('.kc-hhi').innerText()).replace(/\s/g, '') !== '4600') throw new Error('koncentration: HHI ' + await owner.locator('.kc-hhi').innerText());
  if ((await owner.locator('tr.kc-row').first().getAttribute('data-name')) !== 'Storkund AB') throw new Error('koncentration: ordning');
  if (num(await owner.locator('tr.kc-row[data-name="Storkund AB"] td').nth(4).innerText()) !== 75000) throw new Error('koncentration: obetalt inkl. moms');
  if ((await owner.locator('.kc-scenario').getAttribute('data-name')) !== 'Storkund AB' || num(await owner.locator('.kc-loss').innerText()) !== 60000 || num(await owner.locator('.kc-result-after').innerText()) !== 40000) throw new Error('koncentration: bortfall av största kunden ' + await owner.locator('.kc-scenario').innerText());
  await owner.locator('tr.kc-row[data-name="Mellankund AB"] a').click(); await owner.waitForURL(/kund=/);
  if (num(await owner.locator('.kc-loss').innerText()) !== 30000) throw new Error('koncentration: bortfall av vald kund');
  log('Del 5: kundkoncentration med andelar, HHI, obetalt och bortfallsscenario');

  //@@NEXT@@
  await browser.close(); mailServer.close(); viesServer.close();
  console.log('Omgång 42: alla steg gick igenom');
})().catch((e) => { console.error(e); process.exit(1); });
