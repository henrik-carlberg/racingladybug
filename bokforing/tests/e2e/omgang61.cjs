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

  const B = await newCompany('Bank 61 AB', '560861000');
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

  // ================= Del 1: tandvård =================
  const TV = B + '/tandvard';
  const treat = async (vals) => { await go(TV); const f = owner.locator('form.td-new'); await fill(f, vals); await submit(f, 'Bokför behandling'); };
  await treat({ patient: 'Anna Tand', treated_on: day(45), fee: '3000', subsidy: '1200' }); await flash('Behandlingen är bokförd – patienten betalar 1 800,00 kr');
  await treat({ patient: 'Bo Borr', treated_on: TODAY, fee: '800' }); await flash('Behandlingen är bokförd – patienten betalar 800,00 kr');
  await treat({ patient: 'Fel Felsson', treated_on: TODAY, fee: '500', subsidy: '900' }); await flash('Tandvårdsstödet kan inte vara större än arvodet');
  await go(TV);
  assert(await val('.td-fkopen') === '1200,00', 'tandvård: fordran på Försäkringskassan');
  assert(await owner.locator('tr.td-treatment[data-patient="Anna Tand"] .bad').count() === 1, 'tandvård: försenat stöd');
  await owner.locator('tr.td-treatment[data-patient="Anna Tand"] button:has-text("Stödet mottaget")').click(); await flash('Tandvårdsstödet 1 200,00 kr är mottaget');
  { await go(TV); const f = owner.locator('form.td-subnew'); await fill(f, { patient: 'Cilla Frisk', total: '1200', months: '12', start_on: day(40) }); await submit(f, 'Lägg till avtal'); }
  await flash('Frisktandvårdsavtalet är bokfört som förskott');
  await go(TV); await owner.locator('tr.td-sub[data-patient="Cilla Frisk"] button:has-text("Intäktsför 100,00 kr")').click(); await flash('100,00 kr är intäktsfört');
  await go(TV);
  assert(await val('.td-fkopen') === '0,00', 'tandvård: stödet betalt');
  assert(await val('tr.td-sub[data-patient="Cilla Frisk"] .td-left') === '1100,00', 'tandvård: kvar i förskott');
  assert(await owner.locator('tr.td-sub[data-patient="Cilla Frisk"] button').count() === 0, 'tandvård: nästa månad inte slut');
  log('Del 1: tandvård – momsfri behandling, tandvårdsstöd som fordran på Försäkringskassan med försening, frisktandvård i förskott per månad');

  // ================= Del 2: bilverkstad =================
  const BV = B + '/bilverkstad';
  const openOrder = async (vals, warranty = false) => { await go(BV); const f = owner.locator('form.bv-new'); await fill(f, vals); if (warranty) await f.locator('input[name=warranty]').check(); await submit(f, 'Öppna arbetsorder'); };
  const order = (reg) => owner.locator(`section.bv-order[data-reg="${reg}"]`);
  const line = async (reg, kind, vals) => { await go(BV); const f = order(reg).locator('form.bv-line'); await f.locator('select[name=kind]').selectOption(kind); await fill(f, vals); await submit(f, 'Lägg till rad'); };
  await openOrder({ reg_no: 'X', customer: 'Fel Felsson' }); await flash('Ogiltigt registreringsnummer');
  await openOrder({ reg_no: 'abc 123', customer: 'Kalle Kund', complaint: 'Bromsarna tjuter' }); await flash('Arbetsordern är öppnad');
  await line('ABC123', 'labour', { description: 'Byte bromsbelägg', amount: '2000' }); await flash('Raden är tillagd');
  await line('ABC123', 'parts', { description: 'Bromsbelägg fram', amount: '1200', cost: '800' }); await flash('Raden är tillagd');
  await go(BV);
  assert(await val('.bv-wip') === '800,00', 'bilverkstad: pågående arbete');
  assert(await val('section.bv-order[data-reg="ABC123"] .bv-sum') === '3200,00', 'bilverkstad: summa');
  await order('ABC123').locator('button:has-text("Färdig")').click(); await flash('Arbetsordern är färdig');
  await go(BV); await order('ABC123').locator('button:has-text("Lämna ut och fakturera")').click(); await flash('Bilen är utlämnad och fakturerad – 4 000,00 kr inkl. moms');
  await openOrder({ reg_no: 'XYZ789', customer: 'Garanti Gustav', complaint: 'Växellåda' }, true); await flash('Arbetsordern är öppnad');
  await go(BV); await order('XYZ789').locator('button:has-text("Färdig")').click(); await flash('Arbetsordern har inga rader');
  await line('XYZ789', 'labour', { description: 'Byte växellådsolja', amount: '1000' }); await flash('Raden är tillagd');
  await go(BV); await order('XYZ789').locator('button:has-text("Färdig")').click(); await flash('Arbetsordern är färdig');
  await go(BV); await order('XYZ789').locator('button:has-text("Lämna ut och fakturera")').click(); await flash('Bilen är utlämnad och fakturerad – 1 250,00 kr inkl. moms');
  await go(BV);
  assert(await val('.bv-wip') === '0,00', 'bilverkstad: pågående arbete kostnadsfört');
  assert(await order('XYZ789').locator('text=Utlämnad').count() === 1 && await order('XYZ789').locator('text=Garanti').count() >= 1, 'bilverkstad: garantiorder utlämnad');
  log('Del 2: bilverkstad – arbetsorder med arbete och reservdelar, delar till pågående arbete, spärr mot tom order, utlämning och garantiarbete mot tillverkaren');

  // ================= Del 3: blomsterbutik =================
  const BL = B + '/blomster';
  { await go(BL); const f = owner.locator('form.bl-day'); await fill(f, { day: TODAY, store: '1250', arrangement: '2500' }); await submit(f, 'Bokför dagen'); }
  await flash('Dagskassan är bokförd – moms 750,00 kr');
  const net = async (kind, vals) => { await go(BL); const f = owner.locator('form.bl-net'); await f.locator('select[name=kind]').selectOption(kind); await fill(f, vals); await submit(f, 'Bokför order'); };
  await net('out', { ref: 'N-1', recipient: 'Mormor i Malmö', order_on: `${prev}-03`, gross: '625', commission: '125' }); await flash('Nätverksordern är bokförd');
  await net('in', { ref: 'N-2', recipient: 'Begravning Lund', order_on: `${prev}-12`, gross: '500' }); await flash('Nätverksordern är bokförd');
  await net('out', { ref: 'N-1', recipient: 'Dubblett', order_on: `${prev}-03`, gross: '100' }); await flash('Ordernumret finns redan');
  { await go(BL); const f = owner.locator('form.bl-settle'); assert(nb(await f.innerText()).includes('skuld500,00kr,fordran500,00kr'), 'blomster: att avräkna'); await f.locator('input[name=fee]').fill('50'); await submit(f, 'Bokför avräkning'); }
  await flash('Avräkningen är bokförd – vi betalar 50,00 kr till nätverket');
  await go(BL);
  assert(await owner.locator(`text=${prev} är avräknad`).count() === 1 && await owner.locator('tr.bl-order:has-text("Avräknad")').count() === 2, 'blomster: avräknad');
  { const f = owner.locator('form.bl-waste'); await fill(f, { day: TODAY, cost: '600', note: 'Vissna tulpaner' }); await submit(f, 'Bokför svinn'); }
  await flash('Svinnet är bokfört – 20 % av månadens försäljning (över varningsgränsen)');
  await go(BL);
  assert(await owner.locator('.bl-warn').count() === 1, 'blomster: svinnvarning');
  log('Del 3: blomsterbutik – dagskassa med binderier, förmedlade och levererade nätverksordrar, månadsavräkning med avgift och svinn med varning');

  // ================= Del 4: bageri och konditori =================
  const BG = B + '/bageri';
  { await go(BG); const f = owner.locator('form.bg-day'); await fill(f, { day: TODAY, shop: '1120', cafe: '560', other: '125' }); await submit(f, 'Bokför dagen'); }
  await flash('Dagskassan är bokförd – moms 205,00 kr');
  const delivery = async (vals) => { await go(BG); const f = owner.locator('form.bg-delivery'); await fill(f, vals); await submit(f, 'Registrera leverans'); };
  await delivery({ customer: 'Hörnbutiken', delivered_on: `${prev}-05`, net: '1000' }); await flash('Leveransen är registrerad');
  await delivery({ customer: 'Hörnbutiken', delivered_on: `${prev}-10`, net: '500' }); await flash('Leveransen är registrerad');
  { await go(BG); const r = owner.locator(`tr.bg-del:has-text("${prev}-05")`); await r.locator('input[name=returned]').fill('1200'); await submit(r, 'Spara retur'); }
  await flash('Returen kan inte vara större än leveransen');
  { await go(BG); const r = owner.locator(`tr.bg-del:has-text("${prev}-05")`); await r.locator('input[name=returned]').fill('200'); await submit(r, 'Spara retur'); }
  await flash('Returen är registrerad');
  { await go(BG); const r = owner.locator('.bg-toinvoice[data-customer="Hörnbutiken"]'); assert(nb(await r.innerText()).includes('1300,00'), 'bageri: att fakturera'); await r.locator(`button:has-text("Fakturera ${prev}")`).click(); }
  await flash('Grossistfakturan är bokförd – 1 456,00 kr inkl. moms');
  await go(BG);
  assert(await owner.locator('.bg-toinvoice').count() === 0 && await owner.locator('tr.bg-del:has-text("Fakturerad")').count() === 2, 'bageri: leveranser fakturerade');
  const cake = async (vals) => { await go(BG); const f = owner.locator('form.bg-order'); await fill(f, vals); await submit(f, 'Registrera beställning'); };
  await cake({ customer: 'Eva Tårta', item: 'Prinsesstårta 12 bitar', pickup_on: day(2), gross: '672', deposit: '224' }); await flash('Beställningen är registrerad');
  await cake({ customer: 'Olle Glömsk', item: 'Kladdkaka', pickup_on: day(3), gross: '336', deposit: '112' }); await flash('Beställningen är registrerad');
  await go(BG); await owner.locator('tr.bg-cake[data-customer="Eva Tårta"] button:text-is("Hämtad")').click(); await flash('Beställningen är hämtad – 448,00 kr betalt vid hämtning');
  await go(BG); await owner.locator('tr.bg-cake[data-customer="Olle Glömsk"] button:has-text("Ej hämtad")').click(); await flash('Beställningen är avslutad som ej hämtad – 100,00 kr intäktsfört');
  log('Del 4: bageri och konditori – dagskassa 12/25 %, grossistleveranser med retur och månadsfaktura, tårtor med handpenning som hämtas eller inte hämtas');

  // ================= Del 5: städföretag =================
  const ST = B + '/stadning';
  const contract = async (vals, kind) => { await go(ST); const f = owner.locator('form.st-new'); await f.locator('select[name=kind]').selectOption(kind); await fill(f, vals); await submit(f, 'Lägg till avtal'); };
  await contract({ customer: 'Fel Felsson', pnr: '12345', price: '1000', start_on: `${prev}-01` }, 'private'); await flash('Ange personnummer med tolv siffror');
  await contract({ customer: 'Familjen Ren', pnr: '19850101-1234', price: '1000', start_on: `${prev}-01` }, 'private'); await flash('Städavtalet är tillagt');
  await contract({ customer: 'Kontor AB', price: '2000', start_on: `${prev}-01` }, 'business'); await flash('Städavtalet är tillagt');
  const visit = async (customer, d) => { await go(ST); const f = owner.locator(`tr.st-contract[data-customer="${customer}"] form.st-visit`); await f.locator('input[name=visited_on]').fill(d); await submit(f, 'Utfört besök'); };
  await visit('Familjen Ren', `${prev}-05`); await flash('Besöket är registrerat');
  await visit('Familjen Ren', `${prev}-19`); await flash('Besöket är registrerat');
  await visit('Kontor AB', `${prev}-10`); await flash('Besöket är registrerat');
  await go(ST);
  t = await text(owner);
  assert(t.includes('19850101-XXXX') && !t.includes('198501011234'), 'städ: personnumret maskeras');
  await owner.locator(`tr.st-contract[data-customer="Familjen Ren"] button:has-text("Fakturera ${prev}")`).click();
  await flash('Fakturan är bokförd – kunden betalar 1 250,00 kr, RUT 1 250,00 kr begärs från Skatteverket');
  await go(ST); await owner.locator(`tr.st-contract[data-customer="Kontor AB"] button:has-text("Fakturera ${prev}")`).click(); await flash('Fakturan är bokförd – kunden betalar 2 500,00 kr');
  await visit('Familjen Ren', `${prev}-25`); await flash('Månaden är redan fakturerad för avtalet');
  await delivery({ customer: 'Hörnbutiken', delivered_on: `${prev}-20`, net: '300' }); await flash('Kunden är redan fakturerad för den månaden');
  await go(ST);
  assert(await val('.st-rutopen') === '1250,00', 'städ: RUT att få');
  await owner.locator('tr.st-invoice[data-customer="Familjen Ren"] button:has-text("RUT utbetalt")').click(); await flash('RUT 1 250,00 kr är mottaget från Skatteverket');
  { await go(ST); const f = owner.locator('form.st-material'); await fill(f, { day: TODAY, description: 'Mikrofiberdukar', gross: '250' }); await submit(f, 'Bokför material'); }
  await flash('Städmaterialet är bokfört – ingående moms 50,00 kr');
  await go(ST);
  assert(await val('.st-rutopen') === '0,00', 'städ: RUT utbetalt');
  log('Del 5: städföretag – avtal för privat- och företagskunder, utförda besök som månadsfaktura, RUT 50 % mot Skatteverket och städmaterial');

  await browser.close(); mailServer.close(); viesServer.close();
  console.log('Omgång 61: alla steg gick igenom');
})().catch((e) => { console.error(e); process.exit(1); });
