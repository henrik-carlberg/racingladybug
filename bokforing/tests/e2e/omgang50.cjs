// E2E omgång 50: lönekartläggning, friskvårdsbidrag, personalgåvor, föräldralön, affärsgåvor och representation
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

  // ── Del 1: lönekartläggning ──
  const LK = await newCompany('Jämställda AB', '560750000');
  await addEmp(LK, 'Anna', 'Ek', pnr('19850304', true, 21), { monthly_salary: '30000', title: 'Ekonom' });
  await addEmp(LK, 'Berit', 'Ek', pnr('19860405', true, 22), { monthly_salary: '32000', title: 'Ekonom' });
  await addEmp(LK, 'Carl', 'Ek', pnr('19870506', false, 23), { monthly_salary: '35000', title: 'Ekonom' });
  await addEmp(LK, 'David', 'Lager', pnr('19880607', false, 24), { monthly_salary: '36000', title: 'Lagerarbetare' });
  await owner.goto(LK + '/lon/lonekartlaggning');
  for (const [n, l] of [['Ekonomi', '4'], ['Lager', '3']]) { await owner.fill('input[name=name]', n); await owner.fill('input[name=level]', l); await owner.click('button:has-text("Spara grupp")'); await owner.locator('text=Gruppen är sparad').waitFor(); }
  await owner.waitForLoadState('networkidle');
  for (const [n, g] of [['Anna Ek', 'Ekonomi'], ['Berit Ek', 'Ekonomi'], ['Carl Ek', 'Ekonomi'], ['David Lager', 'Lager']]) await owner.locator(`tr.pe-emp[data-name="${n}"] select`).selectOption({ label: g });
  await owner.click('button:has-text("Spara grupper")'); await owner.locator('text=Grupperna är sparade').waitFor();
  const eko = owner.locator('tr.pe-group[data-name="Ekonomi"]');
  if ((await eko.locator('.pe-diff').innerText()).replace(/\s/g, ' ') !== '11,4 %' || (await owner.locator('.pe-unassigned').innerText()).trim() !== '0') throw new Error('lönekartläggning: skillnad ' + (await text(owner)).slice(0, 900));
  if ((await owner.locator('.pe-findings').innerText()).trim() !== '2' || !(await owner.locator('li.pe-finding[data-kind=equivalent]').innerText()).includes('Lager')) throw new Error('lönekartläggning: likvärdigt arbete');
  await owner.check('input[name=done]'); await owner.click('button:has-text("Spara kartläggning")');
  await owner.locator('text=Skriv analysen innan').waitFor();
  await owner.fill('textarea[name=analysis]', 'Carl har längre erfarenhet. Skillnaden mot Lager är inte saklig.'); await owner.fill('textarea[name=action_plan]', 'Höj Anna och Berit med 1 500 kr till nästa år.');
  await owner.check('input[name=done]'); await owner.click('button:has-text("Spara kartläggning")'); await owner.locator('text=Kartläggningen är sparad').waitFor();
  if (!(await owner.locator('.pe-status').innerText()).startsWith('Klar') || (await owner.inputValue('textarea[name=action_plan]')) !== 'Höj Anna och Berit med 1 500 kr till nästa år.') throw new Error('lönekartläggning: klar');
  log('Del 1: lönekartläggning – kön ur personnumret, 11,4 % skillnad inom gruppen, kvinnodominerad grupp mot likvärdig grupp och klar analys med handlingsplan');

  // ── Del 2: friskvårdsbidrag ──
  const FV = await newCompany('Friska AB', '560760000');
  await addEmp(FV, 'Fia', 'Frisk', pnr('19900101', true, 31));
  const fvRun = await newRun(FV);
  const wellness = async (amt, desc) => { await owner.goto(FV + '/lon/friskvard'); await owner.fill('form:has(button:has-text("Registrera bidrag")) input[name=amount]', amt); await owner.fill('form:has(button:has-text("Registrera bidrag")) input[name=description]', desc); await owner.click('button:has-text("Registrera bidrag")'); await owner.locator('text=Bidraget är registrerat').waitFor(); };
  await wellness('4500', 'Årskort gym');
  const fia = owner.locator('tr.wf-row[data-name="Fia Frisk"]');
  if ((await fia.getAttribute('data-state')) !== 'near') throw new Error('friskvård: nära taket');
  await wellness('1000', 'Massage');
  if ((await fia.getAttribute('data-state')) !== 'over' || num(await fia.locator('.wf-total').innerText()) !== 5500) throw new Error('friskvård: över gränsen ' + (await text(owner)).slice(0, 800));
  await fia.locator('button:has-text("som förmån")').click(); await owner.locator('text=Förmånen är lagd på lönekörningen').waitFor();
  if (!(await fia.innerText()).includes('Lagd på lönen')) throw new Error('friskvård: lagd på lönen');
  await owner.goto(fvRun);
  const wRow = owner.locator('tr:has(input[value*="Friskvårdsbidrag"])');
  if ((await wRow.count()) !== 1 || num(await wRow.locator('input[name^=amount_]').inputValue()) !== 5500) throw new Error('friskvård: raden på lönespecen ' + (await text(owner)).slice(0, 800));
  // Tas raden bort från lönespecen kan förmånen läggas på igen
  await wRow.locator('input[name^=desc_]').fill(''); await wRow.locator('input[name^=amount_]').fill('');
  await Promise.all([owner.waitForResponse((r) => r.request().method() === 'POST'), owner.click('button:has-text("Spara och räkna om")')]); await owner.waitForLoadState('networkidle');
  await owner.goto(FV + '/lon/friskvard');
  if (!(await fia.locator('button:has-text("som förmån")').count())) throw new Error('friskvård: kan läggas igen efter borttagen rad');
  log('Del 2: friskvårdsbidrag – nära taket, över 5 000 kr blir hela bidraget förmån på lönekörningen och kan läggas igen om raden tas bort');

  // ── Del 3: personalgåvor ──
  const PG = await newCompany('Givmilda AB', '560770000');
  const b50 = day(-30); const birth = `${Number(b50.slice(0, 4)) - 50}${b50.slice(5, 7)}${b50.slice(8, 10)}`;
  await addEmp(PG, 'Greta', 'Giv', pnr(birth, true, 41), { employment_start: `${YEAR - 10}-01-01` });
  await owner.goto(PG + '/lon/gavor');
  if (!(await owner.locator('li.sg-jubilee[data-name="Greta Giv"]').innerText()).includes('Fyller 50 år')) throw new Error('gåvor: kommande jubileum ' + (await text(owner)).slice(0, 600));
  const gift = async (kind, amt, book) => {
    await owner.goto(PG + '/lon/gavor'); const f = owner.locator('form:has(button:has-text("Registrera gåva"))');
    await f.locator('select[name=kind]').selectOption(kind); await f.locator('input[name=amount]').fill(amt); if (book) await f.locator('input[name=book]').check();
    await f.locator('button').click(); await owner.locator('text=Gåvan är registrerad').waitFor();
  };
  await gift('christmas', '450', true);
  if ((await owner.locator('tr.sg-row[data-taxable="0"] a:has-text("Visa")').count()) !== 1) throw new Error('gåvor: bokförd julgåva ' + (await text(owner)).slice(0, 800));
  await owner.locator('tr.sg-row a:has-text("Visa")').first().click(); await owner.waitForURL(/verifikationer\/\d+/);
  if (!nb(await text(owner)).includes('7690')) throw new Error('gåvor: verifikation på 7690');
  await gift('christmas', '200', false);
  const tax = owner.locator('tr.sg-row[data-taxable="1"]');
  if ((await tax.count()) !== 1 || !(await tax.innerText()).includes('Mer än en julgåva samma år') || num(await owner.locator('.sg-benefit').innerText()) !== 200) throw new Error('gåvor: förmån ' + (await text(owner)).slice(0, 800));
  await gift('jubilee', '2000', false);
  if ((await owner.locator('tr.sg-row[data-taxable="1"]').count()) !== 2 || num(await owner.locator('.sg-benefit').innerText()) !== 2200) throw new Error('gåvor: jubileumsgåva över gränsen');
  log('Del 3: personalgåvor – kommande 50-årsdag, bokförd julgåva på 7690, andra julgåvan och jubileumsgåva över 1 800 kr blir förmån');

  // ── Del 4: föräldralön ──
  const FL = await newCompany('Föräldra AB', '560780000');
  await addEmp(FL, 'Pelle', 'Pappa', pnr('19880808', false, 51), { employment_start: `${YEAR - 3}-01-01` });
  await addEmp(FL, 'Nina', 'Ny', pnr('19950909', true, 52), { employment_start: day(60) });
  const pm = new Date(YEAR, MONTH - 2, 1); const prev = `${pm.getFullYear()}-${String(pm.getMonth() + 1).padStart(2, '0')}`;
  const last = new Date(pm.getFullYear(), pm.getMonth() + 1, 0).getDate();
  await absence(FL, 'Pelle Pappa', 'parental', `${prev}-01`, `${prev}-${last}`);
  await absence(FL, 'Nina Ny', 'parental', day(10), day(5));
  const flRun = await newRun(FL);
  await owner.goto(FL + '/lon/foraldralon');
  if (!(await owner.locator('section.pp-emp[data-name="Nina Ny"] .pp-reason').innerText()).includes('Kortare anställning än 12 månader')) throw new Error('föräldralön: krav på anställningstid ' + (await text(owner)).slice(0, 800));
  const pelle = owner.locator('section.pp-emp[data-name="Pelle Pappa"]');
  const pRow = pelle.locator(`tr.pp-month[data-month="${prev}"]`);
  if (num(await pRow.locator('.pp-amount').innerText()) !== 3000 || num(await pelle.locator('.pp-earned').innerText()) !== 3000) throw new Error('föräldralön: 10 % av 30 000 kr ' + (await text(owner)).slice(0, 800));
  await pRow.locator('button:has-text("Lägg på lönen")').click(); await owner.locator('text=Föräldralönen är lagd på lönekörningen').waitFor();
  if (num(await pelle.locator('.pp-paid').innerText()) !== 3000 || !(await pRow.locator('.pp-paidin').count()) || (await pelle.locator('.pp-left').innerText()).trim() !== '5') throw new Error('föräldralön: utlagd');
  await owner.goto(flRun); if ((await owner.locator(`input[value="Föräldralön ${prev}"]`).count()) !== 1) throw new Error('föräldralön: raden på lönespecen');
  await owner.goto(FL + '/lon/foraldralon'); await owner.fill('input[name=percent]', '20'); await owner.click('button:has-text("Spara regler")'); await owner.locator('text=Reglerna är sparade').waitFor();
  if (num(await owner.locator(`section.pp-emp[data-name="Pelle Pappa"] tr.pp-month[data-month="${prev}"] .pp-amount`).innerText()) !== 6000) throw new Error('föräldralön: ändrad procentsats');
  log('Del 4: föräldralön – 10 % av lönen ur föräldraledigheten, krav på anställningstid, lagd på lönekörningen och ändrade regler');

  // ── Del 5: affärsgåvor och representation ──
  const RP = await newCompany('Representativa AB', '560790000');
  await owner.goto(RP + '/kunder'); await owner.fill('input[name=name]', 'Storkund AB'); await owner.click('button:has-text("Spara kund")'); await owner.waitForURL(/ok=/);
  const rep = async (kind, net, vat, persons, book) => {
    await owner.goto(RP + '/representation'); const f = owner.locator('form:has(button:text-is("Registrera"))');
    await f.locator('select[name=kind]').selectOption(kind); await f.locator('select[name=customer_id]').selectOption({ label: 'Storkund AB' });
    await f.locator('input[name=persons]').fill(String(persons)); await f.locator('input[name=amount_net]').fill(net); await f.locator('input[name=vat]').fill(vat);
    if (book) await f.locator('input[name=book]').check();
    await f.locator('button:text-is("Registrera")').click(); await owner.locator('text=Representationen är registrerad').waitFor();
  };
  await rep('gift', '500', '125', 2, false);
  await rep('gift', '400', '100', 1, false);
  await rep('event', '400', '100', 2, true);
  if ((await owner.locator('.bg-over').innerText()).trim() !== '2' || num(await owner.locator('.bg-deductible').innerText()) !== 860 || num(await owner.locator('.bg-nondeductible').innerText()) !== 550) throw new Error('representation: summor ' + (await text(owner)).slice(0, 1200));
  const sk = owner.locator('tr.bg-customer[data-customer="Storkund AB"]');
  if (num(await sk.locator('.bg-c-ded').innerText()) !== 860 || num(await sk.locator('.bg-c-non').innerText()) !== 550) throw new Error('representation: per kund');
  await owner.locator('tr.bg-row[data-kind=event] a:has-text("Visa")').click(); await owner.waitForURL(/verifikationer\/\d+/);
  const vt = nb(await text(owner));
  if (!vt.includes('6071') || !vt.includes('6072') || !vt.includes('360,00') || !vt.includes('90,00') || !vt.includes('50,00')) throw new Error('representation: kontering ' + vt.slice(0, 800));
  log('Del 5: affärsgåvor och representation – gåva inom och över 300 kr, evenemang 180 kr per person, kontering på 6071/6072/2641 och sammanställning per kund');

  await browser.close(); mailServer.close(); viesServer.close();
  console.log('Omgång 50: alla steg gick igenom');
})().catch((e) => { console.error(e); process.exit(1); });
