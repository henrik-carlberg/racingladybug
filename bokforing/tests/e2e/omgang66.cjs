// E2E omgång 56: personaluthyrning, arrende och jakträtt, tävlingar och priser, bilhandel, vård och tandvård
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

  const B = await newCompany('Bank 66 AB', '560866000');
  const MM = String(new Date().getMonth() + 1).padStart(2, '0');
  const TODAY = day(0), MONTHSTR = TODAY.slice(0, 7);
  // Fjolårets räkenskapsår behövs för uppdrag som utfördes före årsskiftet
  if (new Date(Date.now() - 100 * 864e5).getFullYear() >= YEAR) {
    await owner.goto(B + '/installningar');
    await owner.fill('form:has(button:has-text("Lägg till")) input[name=start]', `${YEAR - 1}-01-01`);
    await owner.fill('form:has(button:has-text("Lägg till")) input[name=end]', `${YEAR - 1}-12-31`);
    await owner.click('form:has(input[name=end]) button:has-text("Lägg till")');
    await owner.locator('text=Räkenskapsåret är tillagt').waitFor();
  }


  const fill = async (form, vals) => { for (const [k, v] of Object.entries(vals)) await form.locator(`[name=${k}]`).fill(v); };
  const submit = async (form, label) => { await form.locator(`button:has-text("${label}")`).click(); await owner.waitForURL(/ok=|error=/); };
  const setHidden = async (loc, value) => { await loc.evaluate((e, v) => { e.value = v; }, value); };
  const prev = (() => { const [y, m] = TODAY.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; })();
  const val = async (sel) => nb(await owner.locator(sel).first().innerText());


  const put = async (form, vals) => { for (const [k, v] of Object.entries(vals)) { const l = form.locator(`[name=${k}]`).first(); if ((await l.evaluate((e) => e.tagName)) === 'SELECT') await l.selectOption(v); else await l.fill(v); } };
  const send = async (url, sel, vals, label) => { await go(url); const f = owner.locator(sel).first(); await put(f, vals); await submit(f, label); };
  const nim = (a, d, month) => { const [y, m] = month.split('-').map(Number); const from = Date.UTC(y, m - 1, 1), to = Date.UTC(y, m, 1), t = (s) => Date.parse(s + 'T00:00:00Z'); return Math.max(0, Math.round((Math.min(t(d), to) - Math.max(t(a), from)) / 864e5)); };

  // ================= Del 1: stuguthyrning =================
  const CB = B + '/stuguthyrning';
  await send(CB, 'form.cb-cabin', { name: 'Stuga Ek' }, 'Lägg till stuga'); await flash('Stugan Stuga Ek är tillagd');
  await send(CB, 'form.cb-cabin', { name: 'Stuga Ek' }, 'Lägg till stuga'); await flash('Stugan finns redan');
  const stay = (vals) => send(CB, 'form.cb-stay', { cabin_id: 'Stuga Ek', ...vals }, 'Bokför vistelse');
  await stay({ guest: 'Anna', arrival: day(20), departure: day(17), rent: '3360', cleaning: '560', deposit: '2000', platform: 'BookEU', commission: '400', paid_on: day(20) });
  await flash('Vistelsen är bokförd – moms 12 % 420,00 kr, omvänd moms på provisionen 100,00 kr, insättning 5 520,00 kr');
  await stay({ guest: 'Dubbel', arrival: day(18), departure: day(15), rent: '1000', paid_on: TODAY }); await flash('Stuga Ek är redan uthyrd till Anna under perioden');
  await stay({ guest: 'Utan plattform', arrival: day(60), departure: day(58), rent: '1000', commission: '100', paid_on: TODAY }); await flash('Ange plattformen som tar ut provisionen');
  await stay({ guest: 'Svensk', arrival: day(70), departure: day(68), rent: '1120', platform: 'Stugor.se', platform_kind: 'se', commission: '100', paid_on: TODAY });
  await flash('Vistelsen är bokförd – moms 12 % 120,00 kr, ingående moms på provisionen 25,00 kr, insättning 995,00 kr');
  await stay({ guest: 'Bertil', arrival: TODAY, departure: day(-2), rent: '1120', deposit: '1000', paid_on: TODAY }); await flash('Vistelsen är bokförd – moms 12 % 120,00 kr, insättning 2 120,00 kr');
  await stay({ guest: 'Cecilia', arrival: day(40), departure: day(30), rent: '5600', deposit: '500', paid_on: day(40) }); await flash('Vistelsen är bokförd');
  await go(CB);
  const sr = (g) => `tr.cb-srow[data-guest="${g}"]`;
  assert(await owner.locator(`${sr('Anna')} .cb-late`).count() === 1 && await owner.locator(`${sr('Bertil')} form.cb-settle`).count() === 0, 'stuga: deposition sen / ej reglerbar före avresan');
  const booked = nim(day(20), day(17), MONTHSTR) + nim(day(40), day(30), MONTHSTR) + nim(TODAY, day(-2), MONTHSTR);
  assert(await val('tr.cb-occ[data-cabin="Stuga Ek"] .cb-nights') === String(booked), 'stuga: nätter ' + await val('tr.cb-occ .cb-nights') + ' ' + booked);
  await send(CB, `${sr('Anna')} form.cb-settle`, { damage: '3000' }, 'Reglera deposition'); await flash('Skadeersättningen är större än depositionen');
  await send(CB, `${sr('Anna')} form.cb-settle`, { damage: '500' }, 'Reglera deposition'); await flash('Depositionen är reglerad – 1 500,00 kr återbetalt, skadeersättning 500,00 kr');
  await go(CB); assert(await owner.locator(`${sr('Anna')} .cb-late`).count() === 0 && await owner.locator(`${sr('Cecilia')} .cb-late`).count() === 1, 'stuga: reglerad');
  log('Del 1: stuguthyrning – vistelse med 12 % moms inkl. städning, plattformsprovision med omvänd moms, dubbelbokningsspärr, deposition med skadeersättning och beläggning');

  // ================= Del 2: reparationer =================
  const RP = B + '/reparation';
  const order = (vals) => send(RP, 'form.rp-new', vals, 'Spara order');
  await order({ customer: 'Kund A', item: 'Vinterskor', category: 'shoe', price: '224', received_on: TODAY }); await flash('Ordern är sparad som nummer');
  await order({ customer: 'Kund B', item: 'Racercykel', category: 'bike', price: '560', received_on: day(95) }); await flash('Ordern är sparad som nummer');
  await order({ customer: 'Kund C', item: 'Klocka', category: 'other', price: '500', received_on: day(40) }); await flash('Ordern är sparad som nummer');
  const rr = (i) => `tr.rp-row[data-item="${i}"]`;
  await send(RP, `${rr('Vinterskor')} form.rp-collect`, { goods: '125' }, 'Hämtad'); await flash('Uthämtningen är bokförd – 349,00 kr varav moms 49,00 kr');
  await go(RP);
  assert(await owner.locator(`${rr('Racercykel')} .rp-late`).count() === 1 && await owner.locator(`${rr('Vinterskor')} .rp-late`).count() === 0 && await owner.locator(`${rr('Racercykel')} form.rp-sell`).count() === 0, 'reparation: ej hämtad');
  await send(RP, `${rr('Racercykel')} form.rp-notify`, { date: day(91) }, 'Kunden underrättad'); await flash(`Underrättelsen är registrerad – saken får säljas från ${day(1)}`);
  await send(RP, `${rr('Klocka')} form.rp-notify`, { date: TODAY }, 'Kunden underrättad'); await flash('Underrättelsen är registrerad');
  await go(RP); assert(await owner.locator(`${rr('Klocka')} form.rp-sell`).count() === 0, 'reparation: inte säljbar före tre månader');
  await send(RP, `${rr('Racercykel')} form.rp-sell`, { sale_price: '800' }, 'Sälj'); await flash('Försäljningen är bokförd – 560,00 kr täcker reparationen, överskott 240,00 kr till kunden');
  log('Del 2: reparationer – skor 12 % och varor 25 %, ej uthämtade efter 30 dagar, underrättelse och försäljning efter tre månader med överskott som skuld');

  // ================= Del 3: biodling =================
  const BE = B + '/biodling';
  await send(BE, 'form.bee-hive', { name: 'Kupa 1' }, 'Lägg till samhälle'); await flash('Samhället Kupa 1 är tillagt');
  await send(BE, 'form.bee-hive', { name: 'Kupa 2' }, 'Lägg till samhälle'); await flash('Samhället Kupa 2 är tillagt');
  await send(BE, 'form.bee-harvest', { hive_id: 'Kupa 1', kg: '12,5', day: TODAY }, 'Registrera skörd'); await flash('Skörden på 12,5 kg från Kupa 1 är registrerad');
  const cost = (vals) => send(BE, 'form.bee-cost-form', { day: TODAY, ...vals }, 'Bokför kostnad');
  await cost({ hive_id: 'Gemensam', kind: 'treatment', gross: '125' }); await flash('Varroabehandling registreras per samhälle');
  await cost({ hive_id: 'Kupa 1', kind: 'treatment', gross: '125' }); await flash('Kostnaden är bokförd – 100,00 kr exkl. moms, ingående moms 25,00 kr');
  await cost({ hive_id: 'Gemensam', kind: 'feed', gross: '224' }); await flash('Kostnaden är bokförd – 200,00 kr exkl. moms, ingående moms 24,00 kr');
  await go(BE);
  const hr = (h) => `tr.bee-row[data-hive="${h}"]`;
  assert(await val(`${hr('Kupa 1')} .bee-cost`) === '200,00' && await val(`${hr('Kupa 1')} .bee-perkg`) === '16,00' && await val(`${hr('Kupa 2')} .bee-cost`) === '100,00', 'biodling: kostnad per samhälle ' + await val(`${hr('Kupa 1')} .bee-cost`));
  assert(await owner.locator(`${hr('Kupa 2')} .bee-untreated`).count() === 1 && await owner.locator(`${hr('Kupa 1')} .bee-untreated`).count() === 0, 'biodling: varroa');
  await send(BE, 'form.bee-sale', { pollination: '250', day: TODAY }, 'Bokför försäljning'); await flash('Ange lantbrukaren som köper pollineringen');
  await send(BE, 'form.bee-sale', { honey: '112', candles: '125', pollination: '250', customer: 'Gård AB', day: TODAY }, 'Bokför försäljning'); await flash('Försäljningen på 487,00 kr är bokförd – moms 12 % 12,00 kr och 25 % 75,00 kr');
  log('Del 3: biodling – honung 12 %, ljus och pollinering 25 %, kostnader med rätt momssats, kostnad per samhälle och kilo, varroavarning');

  // ================= Del 4: coworking =================
  const CW = B + '/coworking';
  const member = async (vals, boxes = []) => { await go(CW); const f = owner.locator('form.cw-new'); await put(f, { started_on: day(60), ...vals }); for (const b of boxes) await f.locator(`[name=${b}]`).check(); await submit(f, 'Lägg till'); };
  await member({ name: 'Desk Dan', kind: 'desk', monthly: '3000' }); await flash('Desk Dan är tillagd');
  await member({ name: 'Kontor AB', orgnr: '5566778899', kind: 'office', monthly: '10000' }, ['voluntary']); await flash('Frivillig skattskyldighet kräver att hyresgästen är momsregistrerad');
  await member({ name: 'Kontor AB', orgnr: '5566778899', kind: 'office', monthly: '10000' }, ['voluntary', 'vat_registered']); await flash('Kontor AB är tillagd med frivillig skattskyldighet');
  await member({ name: 'Ideell förening', kind: 'office', monthly: '5000' }); await flash('Ideell förening är tillagd – hyran är momsfri');
  await go(CW); assert(await owner.locator('.cw-behind').count() === 3 && await val('tr.cw-row[data-name="Ideell förening"] .cw-vat') === 'Momsfri', 'coworking: ej fakturerade');
  await go(B); assert(nb(await owner.locator('body').innerText()).includes('Coworkingmedlemmarsominteärfaktureradeförförramånaden'), 'översikt: coworking');
  await send(CW, 'form.cw-cost', { description: 'El', net: '1000', vat: '250', day: TODAY }, 'Bokför'); await flash('Fakturera hyror eller mötesrum först');
  const nextMonth = (() => { const [y, m] = TODAY.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; })();
  await send(CW, 'form.cw-month', { month: nextMonth }, 'Fakturera månaden'); await flash('Månaden har inte börjat');
  await send(CW, 'form.cw-month', { month: prev }, 'Fakturera månaden'); await flash('3 fakturor är bokförda – 18 000,00 kr exkl. moms, moms 3 250,00 kr');
  await send(CW, 'form.cw-month', { month: prev }, 'Fakturera månaden'); await flash('Alla medlemmar är redan fakturerade för månaden');
  await send(CW, 'form.cw-meeting', { customer: 'Möte AB', hours: '2', rate: '500', day: TODAY }, 'Fakturera'); await flash('Mötesrummet är fakturerat – 1 000,00 kr exkl. moms');
  const sameYear = prev.slice(0, 4) === TODAY.slice(0, 4);
  await send(CW, 'form.cw-cost', { description: 'El', net: '1000', vat: '250', day: TODAY }, 'Bokför');
  await flash(sameYear ? 'Kostnaden är bokförd – avdragsgill moms 184,21 kr (73,7 %)' : 'Kostnaden är bokförd – avdragsgill moms 250,00 kr (100 %)');
  await go(CW); assert(await owner.locator('.cw-behind').count() === 0, 'coworking: fakturerade');
  log('Del 4: coworking – platser 25 %, momsfritt kontor, frivillig skattskyldighet med krav på momsregistrerad hyresgäst, månadsfakturering, mötesrum och avdrag efter omsättning');

  // ================= Del 5: sotning =================
  const CH = B + '/sotning';
  const prop = (vals) => send(CH, 'form.ch-new', vals, 'Lägg till');
  await prop({ owner: 'Eva', address: 'Storgatan 1', kind: 'private', interval_years: '4', last_inspection: `${YEAR - 5}-06-01` }); await flash('Ange ägarens personnummer med tolv siffror');
  await prop({ owner: 'Eva', address: 'Storgatan 1', kind: 'private', pnr: '8001011234', interval_years: '4', last_inspection: `${YEAR - 5}-06-01` }); await flash('Ange ägarens personnummer med tolv siffror');
  await prop({ owner: 'Eva', address: 'Storgatan 1', kind: 'private', pnr: '19800101-1234', interval_years: '4', last_inspection: `${YEAR - 5}-06-01` }); await flash(`Storgatan 1 är tillagd – nästa brandskyddskontroll senast ${YEAR - 1}-06-01`);
  await prop({ owner: 'Lager AB', address: 'Lagergatan 2', kind: 'company', interval_years: '2' }); await flash('Lagergatan 2 är tillagd – brandskyddskontroll saknas');
  await go(CH);
  const cr = (a) => `tr.ch-row[data-address="${a}"]`;
  assert(await owner.locator('.ch-overdue').count() === 2, 'sotning: försenade');
  assert(!nb(await owner.locator('body').innerText()).includes('198001011234') && nb(await owner.locator(cr('Storgatan 1')).innerText()).includes('19800101-XXXX'), 'sotning: personnummer maskas');
  const job = (a, vals) => send(CH, `${cr(a)} form.ch-job`, { day: TODAY, ...vals }, 'Fakturera');
  await job('Storgatan 1', { kind: 'inspection', fee: '800' }); await flash(`Arbetet är fakturerat – 1 000,00 kr, nästa kontroll senast ${YEAR + 4}${TODAY.slice(4)}`);
  await job('Storgatan 1', { kind: 'repair', labour: '10000', material: '2000' }); await flash('Arbetet är fakturerat – 15 000,00 kr, ROT-avdrag 3 750,00 kr');
  await job('Lagergatan 2', { kind: 'sweep', fee: '500' }); await flash('Arbetet är fakturerat – 625,00 kr');
  await go(CH); assert(await owner.locator(`${cr('Storgatan 1')} .ch-overdue`).count() === 0 && await owner.locator(`${cr('Lagergatan 2')} .ch-overdue`).count() === 1, 'sotning: kontroll registrerad');
  log('Del 5: sotning – taxa med 25 % moms, brandskyddskontroll med frist och försenade objekt, reparation med ROT, maskat personnummer');

  // Att göra-listan
  await go(B);
  const home = nb(await owner.locator('body').innerText());
  for (const s of ['Stugdepositionersominteärregleradetvåveckorefteravresan', 'Reparationersominteharhämtatsinom30dagar', 'Bisamhällenutanvarroabehandlingdetsenasteåret', 'Objektmedförsenadbrandskyddskontroll'])
    assert(home.includes(s), 'översikt: ' + s);

  await browser.close(); mailServer.close(); viesServer.close();
  console.log('Omgång 66: alla steg gick igenom');
})().catch((e) => { console.error(e); process.exit(1); });
