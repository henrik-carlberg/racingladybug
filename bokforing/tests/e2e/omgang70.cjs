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

  const B = await newCompany('Bank 70 AB', '560870000');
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


  const put = async (form, vals) => { for (const [k, v] of Object.entries(vals)) { const l = form.locator(`[name=${k}]`).first(); const tag = await l.evaluate((e) => (e.tagName === 'INPUT' && e.type === 'hidden' ? 'HIDDEN' : e.tagName));
    if (tag === 'SELECT') await l.selectOption(await l.evaluate((e, v) => { const o = [...e.options].find((o) => o.value === v || o.text.startsWith(v)); return o ? o.value : v; }, v));
    else if (tag === 'HIDDEN') await setHidden(l, v); else await l.fill(v); } };
  const send = async (url, sel, vals, label) => { await go(url); const f = owner.locator(sel).first(); await put(f, vals); await submit(f, label); };
  const kr = (o) => { const s = (Math.abs(o) / 100).toFixed(2).replace('.', ','); return (o < 0 ? '-' : '') + s.replace(/\B(?=(\d{3})+(?!\d))/g, ' '); };
  const DOM = Number(TODAY.slice(8)), PREVEND = day(DOM);

  // ================= Del 1: guldsmed =================
  const JW = B + '/guldsmed';
  const rec = (vals) => send(JW, 'form.jw-receive', vals, 'Ta emot');
  await rec({ customer: 'Anna', item: 'Ring', deposit: '200' }); await flash('Reparationen är inlämnad');
  await rec({ customer: 'Bo', item: 'Klocka', deposit: '500', received_on: day(90) }); await flash('Reparationen är inlämnad');
  const jr = (i) => `tr.jw-repair[data-item="${i}"]`;
  await send(JW, `${jr('Klocka')} form.jw-ready`, { price: '300', date: day(70) }, 'Klar'); await flash('förskottet är större än priset');
  await send(JW, `${jr('Klocka')} form.jw-ready`, { price: '800', date: day(70) }, 'Klar'); await flash('Klocka är klar att hämta');
  await send(JW, `${jr('Ring')} form.jw-ready`, { price: '1000' }, 'Klar'); await flash('Ring är klar att hämta');
  await send(JW, `${jr('Ring')} form.jw-collect`, {}, 'Hämtad och betald'); await flash('Reparationen är hämtad – kvar att betala 800,00 kr');
  await go(JW); assert(await owner.locator(`${jr('Klocka')} .jw-late`).count() === 1 && await owner.locator(`${jr('Ring')} .jw-late`).count() === 0, 'guldsmed: ej hämtad');
  const buy = (vals) => send(JW, 'form.jw-purchase', { seller: 'Eva', id_doc: 'Körkort 123', ...vals }, 'Köp');
  await buy({ kind: 'resale', pnr: '811218-9875', item: 'Ring', grams: '5', fineness: '18', price: '1500' }); await flash('Ogiltigt personnummer');
  await buy({ kind: 'resale', pnr: '811218-9876', item: 'Begagnad ring', grams: '5', fineness: '18', price: '1500' }); await flash('Inköpet är bokfört – 3,75 g rent guld');
  await buy({ kind: 'melt', pnr: '19811218-9876', item: 'Trasigt armband', grams: '20', fineness: '750', price: '4000' }); await flash('Inköpet är bokfört – 15 g rent guld');
  await go(JW); const jtext = nb(await owner.locator('body').innerText());
  assert(await owner.locator('.jw-pnr').first().innerText() === '19811218-XXXX' && !jtext.includes('198112189876'), 'guldsmed: personnummer maskerat');
  const sale = (vals) => send(JW, 'form.jw-sell', { buyer: 'Kund', item: 'Guld', ...vals }, 'Sälj');
  await sale({ kind: 'new', amount: '2500' }); await flash('Försäljningen är bokförd – moms 500,00 kr');
  await sale({ kind: 'used', amount: '3000' }); await flash('momsen räknas på marginalen');
  await sale({ kind: 'investment', amount: '10000' }); await flash('utan moms (investeringsguld)');
  await sale({ kind: 'refinery', buyer: 'Affinör AB', amount: '5000', vat_no: '5566778899', fine_grams: '10' }); await flash('Ange affinörens svenska momsregistreringsnummer');
  await sale({ kind: 'refinery', buyer: 'Affinör AB', amount: '5000', vat_no: 'SE556677889901', fine_grams: '20' }); await flash('Det finns bara 15 g rent smältguld i lager');
  await sale({ kind: 'refinery', buyer: 'Affinör AB', amount: '5000', vat_no: 'SE556677889901', fine_grams: '10' }); await flash('omvänd skattskyldighet');
  await go(JW); assert(await val('.jw-melt') === '5grentguld', 'guldsmed: smältguld ' + await val('.jw-melt'));
  log('Del 1: guldsmed – reparationer med förskott och klarflagga, guldinköp mot giltigt personnummer som maskeras, nytt 25 %, begagnat via VMB, investeringsguld och smältguld till affinör bara ur lager');

  // ================= Del 2: vingård =================
  const WN = B + '/vingard';
  await send(WN, 'form.wn-harvest', { variety: 'Solaris', kg: '1000', day: day(DOM + 25) }, 'Registrera'); await flash('Skörden är registrerad – 1000 kg Solaris');
  const batch = (vals) => send(WN, 'form.wn-batch', { started_on: day(DOM + 20), ...vals }, 'Starta');
  await batch({ name: 'Solaris 2026', variety: 'Solaris', abv: '12,5' }); await flash('Solaris 2026 är startad');
  await batch({ name: 'Solaris 2026', abv: '12' }); await flash('Det finns redan en tillverkning som heter Solaris 2026');
  await batch({ name: 'Starkvin', abv: '19' }); await flash('Ange alkoholhalten (0–18 %)');
  await batch({ name: 'Cider 2026', variety: 'Äpple', abv: '4,5' }); await flash('Cider 2026 är startad');
  const wr = (n) => `tr.wn-row[data-name="${n}"]`;
  await send(WN, `${wr('Solaris 2026')} form.wn-cost`, { what: 'Jäst', gross: '1250', rate: '25' }, 'Kostnad'); await flash('Kostnaden är bokförd – 1 000,00 kr');
  await send(WN, `${wr('Solaris 2026')} form.wn-cost`, { what: 'Druvor', gross: '2240', rate: '12' }, 'Kostnad'); await flash('Kostnaden är bokförd – 2 000,00 kr');
  await send(WN, `${wr('Cider 2026')} form.wn-cost`, { what: 'Äpplen', gross: '500', rate: '0' }, 'Kostnad'); await flash('Kostnaden är bokförd – 500,00 kr');
  await send(WN, `${wr('Solaris 2026')} form.wn-bottle`, { liters: '700', day: day(DOM + 10) }, 'Buteljera'); await flash('Solaris 2026 är buteljerad');
  await send(WN, `${wr('Cider 2026')} form.wn-bottle`, { liters: '200', day: day(DOM + 10) }, 'Buteljera'); await flash('Cider 2026 är buteljerad');
  const wsell = (vals) => send(WN, 'form.wn-sell', { buyer: 'Kund', day: PREVEND, ...vals }, 'Sälj');
  await wsell({ batch_id: 'Solaris 2026', channel: 'farm', liters: '700,5', net: '10000' }); await flash('Det finns bara 700 liter kvar av Solaris 2026');
  await wsell({ batch_id: 'Solaris 2026', channel: 'farm', liters: '100', net: '10000' }); await flash('Försäljningen är bokförd – moms 2 500,00 kr');
  await wsell({ batch_id: 'Cider 2026', channel: 'trade', liters: '50', net: '2000' }); await flash('Försäljningen är bokförd – moms 500,00 kr');
  const prevM = PREVEND.slice(0, 7);
  await go(WN); assert(await owner.locator('.wn-untaxed').count() === 1 && await val(`${wr('Solaris 2026')} .wn-left`) === '600', 'vingård: odeklarerat och lager');
  assert(nb(await owner.locator(wr('Solaris 2026')).innerText()).includes('0,7l/kg'), 'vingård: utbyte');
  await send(WN, 'form.wn-declare', { month: prevM }, 'Deklarera'); await flash(`Alkoholskatten för ${prevM} är bokförd – 3 289,00 kr`);
  await send(WN, 'form.wn-declare', { month: prevM }, 'Deklarera'); await flash(`Alkoholskatten för ${prevM} är redan deklarerad`);
  await wsell({ batch_id: 'Solaris 2026', channel: 'farm', liters: '10', net: '1000' }); await flash(`Alkoholskatten för ${prevM} eller senare är redan deklarerad`);
  await wsell({ batch_id: 'Solaris 2026', channel: 'systembolaget', liters: '10', net: '1000', day: TODAY }); await flash('Försäljningen är bokförd – moms 250,00 kr');
  await go(WN); assert(await owner.locator('.wn-untaxed').count() === 0 && await val(`${wr('Solaris 2026')} .wn-left`) === '590', 'vingård: efter deklaration');
  log('Del 2: vingård – skörd och utbyte per kilo, kostnader till pågående tillverkning, buteljering, försäljning ur lager och alkoholskatt per skatteklass som låser månaden');

  // ================= Del 3: plantskola =================
  const NP = B + '/plantskola';
  await send(NP, 'form.np-lot', { name: 'Rosor 2026', qty: '1000', started_on: day(30) }, 'Lägg till'); await flash('Partiet Rosor 2026 är registrerat');
  const nr = `tr.np-row[data-name="Rosor 2026"]`;
  await send(NP, `${nr} form.np-cost`, { what: 'Krukor och jord', gross: '12500', rate: '25' }, 'Kostnad'); await flash('Kostnaden är bokförd – 10 000,00 kr');
  await send(NP, `${nr} form.np-waste`, { qty: '50', reason: 'Frost' }, 'Svinn'); await flash('Svinnet är bokfört – 500,00 kr');
  const ord = (vals) => send(NP, 'form.np-order', { lot_id: 'Rosor 2026', ...vals }, 'Beställ');
  await ord({ customer: 'Trädgårdsföreningen', qty: '900', gross: '20000' }); await flash('Förbeställningen är registrerad');
  await ord({ customer: 'För många', qty: '100', gross: '2000' }); await flash('Bara 50 plantor i Rosor 2026 är lediga');
  await send(NP, `${nr} form.np-waste`, { qty: '60', reason: 'Sjukdom' }, 'Svinn'); await flash('Bara 50 plantor i partiet är inte förbeställda');
  await ord({ customer: 'Kalle', qty: '20', gross: '1000', deposit: '200', ordered_on: day(10), deliver_on: day(5) }); await flash('Förbeställningen är registrerad');
  await ord({ customer: 'Sen kund', qty: '5', gross: '250', ordered_on: day(10), deliver_on: day(2) }); await flash('Förbeställningen är registrerad');
  const no = (c) => `tr.np-ordered[data-customer="${c}"]`;
  await go(NP); assert(await owner.locator(`${no('Kalle')} .np-late`).count() === 1 && await owner.locator(`${no('Trädgårdsföreningen')} .np-late`).count() === 0, 'plantskola: försenad');
  await send(NP, `${no('Kalle')} form.np-deliver`, {}, 'Levererad'); await flash('Beställningen är levererad – 800,00 kr att fakturera');
  const plant = (vals) => send(NP, 'form.np-plant', { customer: 'Olle', ...vals }, 'Fakturera');
  await plant({ labour: '2000', plants: '500' }); await flash('Välj partiet plantorna kommer från');
  await plant({ pnr: '811218-9875', labour: '2000' }); await flash('Ogiltigt personnummer');
  await plant({ pnr: '811218-9876', labour: '2000', lot_id: 'Rosor 2026', qty: '10', plants: '500' }); await flash('kunden betalar 1 500,00 kr, RUT 1 000,00 kr begärs från Skatteverket');
  await go(NP); assert(await val(`${nr} .np-left`) === '920' && await val(`${nr} .np-svinn`) === '5%' && await val(`${nr} .np-value`) === '9200,00', 'plantskola: parti ' + await val(`${nr} .np-value`));
  assert(await val('.np-rut') === '1000,00' && !nb(await owner.locator('body').innerText()).includes('198112189876'), 'plantskola: RUT och maskning');
  log('Del 3: plantskola – parti till tillverkningskostnad, svinn med genomsnittskostnad, förbeställningar som reserverar plantor, leverans med förskott och plantering med RUT');

  // ================= Del 4: skrädderi =================
  const TL = B + '/skradderi';
  const tcreate = (vals) => send(TL, 'form.tl-create', vals, 'Registrera');
  await tcreate({ kind: 'measure', customer: 'Herr Ek', garment: 'Kostym', price: '100', deposit: '200' }); await flash('Förskottet är större än priset');
  await tcreate({ kind: 'measure', customer: 'Herr Ek', garment: 'Kostym', price: '10000', deposit: '4000', fabric: '2500' }); await flash('Beställningen av Kostym är registrerad');
  await tcreate({ kind: 'alteration', customer: 'Fru Ask', garment: 'Byxor', price: '500', ordered_on: day(200) }); await flash('Beställningen av Byxor är registrerad');
  await tcreate({ kind: 'alteration', customer: 'Lisa', garment: 'Kappa', price: '3000', ordered_on: day(30) }); await flash('Beställningen av Kappa är registrerad');
  await tcreate({ kind: 'alteration', customer: 'Per', garment: 'Jacka', price: '700', ordered_on: day(200) }); await flash('Beställningen av Jacka är registrerad');
  const tr = (g) => `tr.tl-row[data-garment="${g}"]`;
  await send(TL, `${tr('Kostym')} form.tl-fitting`, {}, 'Provning'); await flash('Provning 1 är noterad');
  await send(TL, `${tr('Kostym')} form.tl-fitting`, {}, 'Provning'); await flash('Provning 2 är noterad');
  await send(TL, `${tr('Kostym')} form.tl-ready`, {}, 'Klar'); await flash('Kostym är klar att hämta');
  await send(TL, `${tr('Kostym')} form.tl-collect`, {}, 'Hämtad och betald'); await flash('Plagget är hämtat – kvar att betala 6 000,00 kr');
  for (const [g, d] of [['Byxor', day(150)], ['Kappa', day(20)], ['Jacka', day(100)]]) { await send(TL, `${tr(g)} form.tl-ready`, { date: d }, 'Klar'); await flash(`${g} är klar att hämta`); }
  await send(TL, `${tr('Byxor')} form.tl-notice`, { date: day(120) }, 'Kunden underrättad'); await flash('Underrättelsen är noterad – plagget får säljas från');
  await send(TL, `${tr('Kappa')} form.tl-notice`, { date: TODAY }, 'Kunden underrättad'); await flash('Underrättelsen är noterad');
  const st = async (g) => owner.locator(tr(g)).getAttribute('data-status');
  await go(TL); assert(await st('Byxor') === 'sellable' && await st('Kappa') === 'noticed' && await st('Jacka') === 'uncollected' && await st('Kostym') === 'collected', 'skrädderi: status');
  assert(await owner.locator(`${tr('Kappa')} form.tl-sell`).count() === 0, 'skrädderi: inte säljbar före tre månader');
  await send(TL, `${tr('Byxor')} form.tl-sell`, { proceeds: '800' }, 'Sålt'); await flash('Plagget är sålt – 300,00 kr ska betalas till kunden');
  await send(TL, `${tr('Byxor')} form.tl-surplus`, {}, 'Betala ut'); await flash('300,00 kr är utbetalt till kunden');
  await go(TL); assert(await owner.locator(`${tr('Byxor')} form.tl-surplus`).count() === 0 && await st('Byxor') === 'sold', 'skrädderi: överskott betalt');
  log('Del 4: skrädderi – måttbeställning med förskott, provningar och inköpt tyg, underrättelse och försäljning tidigast tre månader senare med överskott till kunden');

  // ================= Del 5: bowling =================
  const BW = B + '/bowling';
  await send(BW, 'form.bw-visit', { customer: 'Firma AB', lanes: '2', hours: '1,5', rate: '300', food: '224', shop: '125' }, 'Bokför'); await flash('Bokningen är bokförd – moms 99,94 kr');
  await send(BW, 'form.bw-party', { customer: 'Familjen Berg', kids: '10', price: '200' }, 'Bokför'); await flash('Ange listpriserna för bowling, mat och kalaspåse');
  await send(BW, 'form.bw-party', { customer: 'Familjen Berg', kids: '10', price: '200', list_lanes: '150', list_food: '100', list_bag: '50' }, 'Bokför'); await flash('Kalaset är bokfört – moms 194,70 kr');
  const LS = day(100), LE = day(-100);
  await send(BW, 'form.bw-league', { name: 'Höstserien', starts_on: LS, ends_on: LE, fee: '1060', teams: '10' }, 'Fakturera'); await flash('Serien är fakturerad – 10 600,00 kr');
  await send(BW, 'form.bw-league', { name: 'Höstserien', starts_on: LS, ends_on: LE, fee: '1060', teams: '10' }, 'Fakturera'); await flash('Det finns redan en serie som heter Höstserien');
  const mi = (a, b) => { const [ay, am] = a.split('-').map(Number), [by, bm] = b.split('-').map(Number); return (by - ay) * 12 + (bm - am); };
  const total = mi(LS, LE) + 1, done = Math.min(total, Math.max(0, mi(LS, prevM) + 1)), earned = Math.round(1000000 * done / total);
  await go(B); assert(nb(await owner.locator('body').innerText()).includes('Seriespelattintäktsföraförförramånaden'), 'översikt: seriespel');
  await send(BW, 'form.bw-recognize', { month: prevM }, 'Intäktsför'); await flash(`${kr(earned)} kr är intäktsfört`);
  await go(BW); assert(await val('tr.bw-league-row .bw-recognized') === nb(kr(earned)) && await owner.locator('form.bw-recognize').count() === 0, 'bowling: intäktsfört ' + await val('tr.bw-league-row .bw-recognized'));
  assert(await owner.locator('tr.bw-row[data-kind="party"]').count() === 1, 'bowling: kalas');
  log('Del 5: bowling – banhyra 6 %, mat 12 % och skohyra 25 %, kalaspaket fördelat efter listpriser och seriespel som intäktsförs per månad');

  // ================= Del 6: momsrutor =================
  await go(`${B}/rapporter/moms?from=${MONTHSTR}-01&to=${TODAY}`);
  await owner.locator('details.vat-sales summary').click();
  const vb = async (a) => nb(await owner.locator(`tr.vat-sale[data-account="${a}"] .vat-sale-box`).innerText());
  for (const [a, b] of [[3219, '05'], [3220, '05'], [3221, '42'], [3234, '41'], [3211, 'Utanför'], [3222, '05'], [3223, '05'], [3224, '05'], [3225, '05'], [3226, '05'], [3227, '05'], [3228, '05']]) assert(await vb(a) === b, `moms: konto ${a} i ruta ${await vb(a)}`);
  const boxAmt = async (b) => nb(await owner.locator('tr', { has: owner.locator(`td:text-is("${b}")`) }).first().locator('td.num').innerText());
  assert(await boxAmt('42') === '10000' && await boxAmt('41') === '5000', 'moms: ruta 42 ' + await boxAmt('42') + ' ruta 41 ' + await boxAmt('41'));
  log('Del 6: momsdeklarationen – investeringsguld i ruta 42, guld till affinör i ruta 41, VMB-försäljning utanför och branschkontona i ruta 05');

  // Att göra-listan
  await go(B);
  const home = nb(await owner.locator('body').innerText());
  for (const s of ['Klarareparationersomintehämtatspå60dagar', 'Förbeställningaravplantorsomintelevereratsitid', 'Plaggsomintehämtats–underrättakundenellersälj']) assert(home.includes(s), 'översikt: ' + s);
  assert(!home.includes('Månadermedvinförsäljningutandeklareradalkoholskatt'), 'översikt: vin deklarerat');

  await browser.close(); mailServer.close(); viesServer.close();
  console.log('Omgång 70: alla steg gick igenom');
})().catch((e) => { console.error(e); process.exit(1); });
