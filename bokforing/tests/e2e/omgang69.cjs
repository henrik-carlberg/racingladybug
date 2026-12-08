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

  const B = await newCompany('Bank 69 AB', '560869000');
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
  const send = async (url, sel, vals, label, boxes = []) => { await go(url); const f = owner.locator(sel).first(); await put(f, vals); for (const b of boxes) await f.locator(`[name=${b}]`).check(); await submit(f, label); };
  const click = async (url, sel) => { await go(url); await owner.locator(sel).first().click(); await owner.waitForURL(/ok=|error=/); };
  const md = TODAY.slice(5), WINTER = md >= '10-01' && md <= '12-15';

  // ================= Del 1: däckhotell =================
  const TH = B + '/dackhotell';
  const tset = (vals) => send(TH, 'form.th-set', vals, 'Spara');
  await tset({ regno: 'ABC 123', owner: 'Olle', kind: 'winter', tread_mm: 'abc' }); await flash('Ange mönsterdjupet i millimeter');
  await tset({ regno: 'ABC 123', owner: 'Olle', kind: 'winter', dims: '205/55R16', tread_mm: '3,5', rack: 'A1' }); await flash('Däcksatsen för ABC123 är sparad – däcken bör bytas');
  await tset({ regno: 'ABC123', owner: 'Olle', kind: 'summer', tread_mm: '6' }); await flash('Däcksatsen för ABC123 är sparad');
  await tset({ regno: 'XYZ 999', owner: 'Stina', kind: 'winter', tread_mm: '7' }); await flash('Däcksatsen för XYZ999 är sparad');
  await tset({ regno: 'DEF 456', owner: 'Per', kind: 'winter', tread_mm: '8' }); await flash('Däcksatsen för DEF456 är sparad');
  const ts = (s) => `tr.th-row[data-set="${s}"]`;
  await go(TH); assert(await owner.locator(`${ts('ABC123-winter')} .th-replace`).count() === 1 && await owner.locator(`${ts('ABC123-summer')} .th-replace`).count() === 0, 'däck: byt');
  await send(TH, `${ts('ABC123-winter')} form.th-storage`, { starts_on: day(40), ends_on: day(-325), net: '1000' }, 'Fakturera förvaring'); await flash('Förvaringen är fakturerad – 1 250,00 kr som förutbetald intäkt');
  await send(TH, `${ts('XYZ999-winter')} form.th-storage`, { starts_on: TODAY, ends_on: day(-180), net: '500' }, 'Fakturera förvaring'); await flash('Förvaringen är fakturerad – 625,00 kr');
  await click(TH, 'form.th-recognize button'); await flash('Förvaringsintäkt på 114,78 kr är förd för 2 förvaringar');
  await go(TH); assert(await val('.th-prepaid') === '1385,22', 'däck: förutbetalt ' + await val('.th-prepaid'));
  await send(TH, `${ts('DEF456-winter')} form.th-storage`, { starts_on: TODAY, ends_on: day(-100), net: '300' }, 'Fakturera förvaring'); await flash('Förvaringen är fakturerad');
  await send(TH, `${ts('XYZ999-winter')} form.th-book`, { booked_on: day(-3) }, 'Boka skifte'); await flash('Skiftet för XYZ999 är bokat');
  await send(TH, `${ts('ABC123-winter')} form.th-change`, { change_net: '400', tyres_net: '4000', tread_mm: '8' }, 'Skifte utfört'); await flash('Skiftet är fakturerat – 5 500,00 kr');
  await send(TH, `${ts('ABC123-winter')} form.th-change`, { change_net: '400' }, 'Skifte utfört'); await flash('Ett skifte för ABC123 är redan fakturerat');
  await go(TH);
  assert(await owner.locator(`${ts('ABC123-winter')} .th-replace`).count() === 0 && await owner.locator(`${ts('XYZ999-winter')} .th-booked`).count() === 1, 'däck: skifte');
  if (WINTER) assert(await owner.locator(`${ts('DEF456-winter')} .th-waiting`).count() === 1 && await owner.locator(`${ts('ABC123-winter')} .th-waiting`).count() === 0
    && await owner.locator(`${ts('XYZ999-winter')} .th-waiting`).count() === 0, 'däck: ej bokat skifte');
  log('Del 1: däckhotell – däcksatser med mönsterdjup och bytesflagga, förvaring i förskott som intäktsförs per dag, bokat och utfört hjulskifte med nya däck');

  // ================= Del 2: biluthyrning =================
  const RN = B + '/biluthyrning';
  await send(RN, 'form.rn-car', { regno: 'CAR 001', model: 'Volvo V60', day_rate: '500', free_km: '100', km_rate: '2,50' }, 'Spara bil'); await flash('CAR001 är sparad');
  await send(RN, 'form.rn-car', { regno: 'CAR 002', model: 'Kia Ceed', day_rate: '400' }, 'Spara bil'); await flash('CAR002 är sparad');
  const start = (vals) => send(RN, 'form.rn-start', vals, 'Hyr ut');
  await start({ car_id: 'CAR001', customer: 'Anna', starts_on: day(3), ends_on: TODAY, deposit: '3000' }); await flash('CAR001 är uthyrd');
  await start({ car_id: 'CAR001', customer: 'Bo', starts_on: TODAY, ends_on: day(-2) }); await flash('CAR001 är redan uthyrd under perioden');
  await start({ car_id: 'CAR002', customer: 'Cecilia', starts_on: day(10), ends_on: day(5) }); await flash('CAR002 är uthyrd');
  const rr = (c) => `tr.rn-row[data-customer="${c}"]`;
  await send(RN, `${rr('Anna')} form.rn-return`, { km: '500', fuel: '400', damage: '10000', excess: '5000' }, 'Återlämnad'); await flash('Ange försäkringsbolaget');
  await send(RN, `${rr('Anna')} form.rn-return`, { km: '500', fuel: '400', damage: '10000', excess: '5000', insurer: 'If' }, 'Återlämnad');
  await flash('Hyran är avslutad – 3 dygn, 200 extra km, att betala 8 000,00 kr, kvar att fakturera 5 000,00 kr, försäkringsbolaget 5 000,00 kr');
  await send(RN, `${rr('Anna')} form.rn-paid`, {}, 'Försäkringen betald'); await flash('Försäkringsbolagets betalning på 5 000,00 kr är bokförd');
  await go(RN);
  assert(await owner.locator(`${rr('Cecilia')} .rn-overdue`).count() === 1 && await owner.locator(`${rr('Anna')} .rn-overdue`).count() === 0, 'hyra: ej återlämnad');
  const cr = (r) => `tr.rn-car-row[data-regno="${r}"]`;
  assert(await val(`${cr('CAR001')} .rn-util`) === '3,3%' && await val(`${cr('CAR001')} .rn-rev`) === '2000,00' && await val(`${cr('CAR002')} .rn-util`) === '11,1%', 'hyra: beläggning ' + await val(`${cr('CAR001')} .rn-util`));
  log('Del 2: biluthyrning – dygn och extra km med 25 % moms, deposition som avräknas, skada med självrisk utanför momsen och resten från försäkringsbolaget, dubbelbokning spärras, beläggning');

  // ================= Del 3: tandtekniker =================
  const DL = B + '/tandtekniker';
  const order = (vals) => send(DL, 'form.dl-new', vals, 'Registrera');
  await order({ clinic: 'Tandläkarna AB', ref: '19900101-1234', work: 'Krona', price: '4000', promised_on: day(2) }); await flash('Ange klinikens referens – inte patientens personnummer');
  await order({ clinic: 'Tandläkarna AB', ref: 'P-17', work: 'Krona', price: '4000', alloy: '1000', promised_on: day(2) }); await flash('Beställningen är registrerad');
  await order({ clinic: 'Tandläkarna AB', ref: 'P-18', work: 'Bro', price: '8000', promised_on: day(-5) }); await flash('Beställningen är registrerad');
  await order({ clinic: 'Tandläkarna AB', ref: 'P-19', work: 'Inlägg', price: '1500', promised_on: day(1) }); await flash('Beställningen är registrerad');
  await order({ clinic: 'Klinik Syd', ref: 'S-1', work: 'Skena', price: '2000', promised_on: day(-3) }); await flash('Beställningen är registrerad');
  const dr = (r) => `tr.dl-row[data-ref="${r}"][data-remake="0"]`;
  await go(DL); assert(await owner.locator(`${dr('P-17')} .dl-late`).count() === 1 && await owner.locator(`${dr('P-18')} .dl-late`).count() === 0, 'tandtekniker: försenad');
  await send(DL, `${dr('P-17')} form.dl-deliver`, {}, 'Levererad'); await flash('Arbetet är levererat – garantiavsättning 150,00 kr');
  await send(DL, `${dr('S-1')} form.dl-deliver`, {}, 'Levererad'); await flash('Arbetet är levererat – garantiavsättning 60,00 kr');
  await send(DL, `${dr('P-17')} form.dl-remake`, { cost: '100' }, 'Gör om'); await flash('Omgörningen är registrerad – 100,00 kr ur garantiavsättningen');
  await send(DL, `${dr('P-17')} form.dl-remake`, { cost: '200' }, 'Gör om'); await flash('Omgörningen är registrerad – 50,00 kr ur garantiavsättningen, 150,00 kr utöver avsättningen');
  await send(DL, 'form.dl-month', {}, 'Fakturera månaden'); await flash('2 kliniker är fakturerade – 7 000,00 kr momsfritt');
  await send(DL, 'form.dl-month', {}, 'Fakturera månaden'); await flash('Det finns inga levererade arbeten att fakturera för månaden');
  await send(DL, `${dr('P-18')} form.dl-deliver`, { pct: '0' }, 'Levererad'); await flash('Arbetet är levererat – garantiavsättning 0,00 kr');
  await send(DL, 'form.dl-month', {}, 'Fakturera månaden'); await flash('1 kliniker är fakturerade – 8 000,00 kr momsfritt');
  await go(DL); assert(await val('.dl-provision') === '60,00' && await owner.locator('form.dl-release button').isDisabled(), 'tandtekniker: avsättning ' + await val('.dl-provision'));
  assert(await owner.locator('tr.dl-row[data-ref="P-17"][data-remake="1"]').count() === 2, 'tandtekniker: omgörningar');
  log('Del 3: tandtekniker – inga personnummer, momsfria arbeten med legering, garantiavsättning vid leverans, omgörning ur avsättningen och månadsfaktura per klinik');

  // ================= Del 4: bilskrot =================
  const SY = B + '/bilskrot';
  const recv = (vals) => send(SY, 'form.sy-receive', { received_on: TODAY, ...vals }, 'Ta emot');
  await recv({ regno: 'AAA 111', seller: 'Privat Per', seller_kind: 'private', price: '1000', weight_kg: '1200', received_on: day(40) }); await flash('AAA111 är mottagen');
  await recv({ regno: 'BBB 222', seller: 'Bilfirma AB', seller_kind: 'company', price: '2500', vat: '600', weight_kg: '1000' }); await flash('Momsen kan inte vara mer än 25 %');
  await recv({ regno: 'BBB 222', seller: 'Bilfirma AB', seller_kind: 'company', price: '2500', vat: '500', fee: '250', weight_kg: '1000' }); await flash('BBB222 är mottagen – ingående moms 500,00 kr');
  await recv({ regno: 'CCC 333', seller: 'Verkstad AB', seller_kind: 'company_rc', price: '2000', weight_kg: '900' }); await flash('CCC333 är mottagen – ingående moms 500,00 kr');
  await recv({ regno: 'BBB222', seller: 'Bilfirma AB', weight_kg: '1000' }); await flash('BBB222 är redan mottagen och inte anmäld som skrotad');
  const scrapSale = (vals) => send(SY, 'form.sy-scrap', { day: TODAY, ...vals }, 'Fakturera');
  await scrapSale({ buyer: 'Stena Metall', vat_no: 'SE556677889901', kg: '500', net: '1000' }); await flash('Det finns bara 0 kg skrot från anmälda fordon');
  const sr = (r) => `tr.sy-row[data-regno="${r}"]`;
  await send(SY, `${sr('BBB222')} form.sy-report`, {}, 'Anmäld som skrotad'); await flash('BBB222 är anmäld som skrotad');
  await scrapSale({ buyer: 'Stena Metall', vat_no: '5566778899', kg: '800', net: '1600' }); await flash('Ange köparens svenska momsregistreringsnummer');
  await scrapSale({ buyer: 'Stena Metall', vat_no: 'SE 556677-8899 01', kg: '800', net: '1600' }); await flash('Skrotet är fakturerat – 1 600,00 kr utan moms (omvänd skattskyldighet)');
  await send(SY, 'form.sy-part', { buyer: 'Kalle', item: 'Backspegel', gross: '125', day: TODAY }, 'Sälj'); await flash('Delen är såld – moms 25,00 kr');
  await go(SY); assert(await val('.sy-stock') === '200kg' && await owner.locator(`${sr('AAA111')} .sy-late`).count() === 1 && await owner.locator(`${sr('BBB222')} .sy-late`).count() === 0, 'bilskrot: lager och anmälan');
  log('Del 4: bilskrot – privat inköp utan moms och från företag med moms, mottagningsavgift, skrot bara från anmälda fordon med omvänd skattskyldighet och momsregistreringsnummer, delar 25 %');

  // ================= Del 5: momsrutor 05, 41 och 42 =================
  await go(`${B}/rapporter/moms?from=${MONTHSTR}-01&to=${TODAY}`);
  await owner.locator('details.vat-sales summary').click();
  const vb = async (a) => nb(await owner.locator(`tr.vat-sale[data-account="${a}"] .vat-sale-box`).innerText());
  for (const [a, b] of [[3206, '05'], [3207, '05'], [3208, '05'], [3209, '05'], [3217, '05'], [3218, '05'], [3216, '42'], [3233, '41'], [3210, 'Utanför']]) assert(await vb(a) === b, `moms: konto ${a} i ruta ${await vb(a)}`);
  const boxAmt = async (b) => nb(await owner.locator('tr', { has: owner.locator(`td:text-is("${b}")`) }).first().locator('td.num').innerText());
  assert(await boxAmt('42') === '15000' && await boxAmt('41') === '1600', 'moms: ruta 42 ' + await boxAmt('42') + ' ruta 41 ' + await boxAmt('41'));
  log('Del 5: momsdeklarationen – branschkonton 32xx i ruta 05, tandtekniska arbeten i ruta 42, skrot med omvänd skattskyldighet i ruta 41 och skadestånd utanför');

  // Att göra-listan
  await go(B);
  const home = nb(await owner.locator('body').innerText());
  for (const s of ['Hyrbilarsominteåterlämnatsefteravtalatdatum', 'Tandtekniskabeställningarsomintelevereratstillutlovatdatum', 'Fordonsominteanmältssomskrotadeinom30dagar', ...(WINTER ? ['Förvaradedäcksatserutanbokathjulskifteunderskiftesperioden'] : [])])
    assert(home.includes(s), 'översikt: ' + s);

  await browser.close(); mailServer.close(); viesServer.close();
  console.log('Omgång 69: alla steg gick igenom');
})().catch((e) => { console.error(e); process.exit(1); });
