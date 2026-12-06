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

  const B = await newCompany('Bank 60 AB', '560860000');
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

  // ================= Del 1: optiker =================
  const OP = B + '/optiker';
  const sale = async (vals, kind) => { await go(OP); const f = owner.locator('form.op-sale'); await fill(f, vals); await f.locator('select[name=kind]').selectOption(kind); await submit(f, 'Bokför försäljning'); };
  await sale({ customer: 'Lisa Liten', sold_on: day(40), gross: '2500', subsidy: '800' }, 'glasses'); await flash('Försäljningen är bokförd – moms 500,00 kr, glasögonbidrag 800,00 kr att få från regionen');
  await sale({ customer: 'Per Prov', sold_on: TODAY, gross: '600' }, 'exam'); await flash('Synundersökningen är bokförd utan moms');
  await go(OP);
  assert((await owner.locator('tr.op-row[data-customer="Lisa Liten"]').getAttribute('data-late')) === '1', 'optiker: sent bidrag');
  assert(await val('.op-region') === '800,00', 'optiker: fordran på regionen');
  await owner.locator('tr.op-row[data-customer="Lisa Liten"] button:has-text("Bidrag mottaget")').click(); await flash('Bidraget 800,00 kr från regionen är bokfört');
  { await go(OP); const f = owner.locator('form.op-subnew'); await fill(f, { customer: 'Linus Lins', deliveries: '4', gross: '1200' }); await submit(f, 'Sälj linsabonnemang'); }
  await flash('Linsabonnemanget är sålt – moms 240,00 kr');
  await go(OP); await owner.locator('tr.op-sub[data-customer="Linus Lins"] button:has-text("Leverera")').click(); await flash('Leveransen är bokförd – 240,00 kr intäktsfört');
  await go(OP);
  assert(await val('.op-region') === '0,00', 'optiker: bidraget betalt');
  assert(await val('.op-lens-deferred') === '720,00', 'optiker: förskott linser');
  log('Del 1: optiker – momsfri synundersökning, glasögon med 25 % moms och glasögonbidrag från regionen, linsabonnemang som förskott per leverans');

  // ================= Del 2: bokhandel och förlag =================
  const BK = B + '/bokhandel';
  const bday = async (vals) => { await go(BK); const f = owner.locator('form.bk-day'); await fill(f, vals); await submit(f, 'Bokför dagskassa'); };
  await bday({ day: TODAY, books: '1060', other: '125' }); await flash('Dagskassan är bokförd – moms 85,00 kr');
  await bday({ day: TODAY, books: '10' }); await flash('Dagen är redan bokförd');
  const binv = async (vals) => { await go(BK); const f = owner.locator('form.bk-new'); await fill(f, vals); await submit(f, 'Bokför faktura'); };
  await binv({ store: 'Bokia Nord', invoiced_on: day(300), net: '10000', return_pct: '20' }); await flash('Fakturan är bokförd – moms 600,00 kr, returreserv 2 000,00 kr');
  await binv({ store: 'Akademibok', invoiced_on: day(10), net: '5000', return_pct: '10' }); await flash('Fakturan är bokförd – moms 300,00 kr, returreserv 500,00 kr');
  const bret = async (net) => { await go(BK); const r = owner.locator('tr.bk-invoice[data-store="Akademibok"]'); await r.locator('input[name=net]').fill(net); await submit(r, 'Registrera retur'); };
  await bret('300'); await flash('Returen är krediterad – 300,00 kr från reserven');
  await bret('400'); await flash('Returen är krediterad – 200,00 kr från reserven, 200,00 kr utöver reserven');
  await go(BK);
  assert(await val('.bk-reserve') === '2000,00', 'bokhandel: reserv före avstämning');
  await owner.locator('button:has-text("Stäm av")').click(); await flash('Kvartalet är avstämt – 2 000,00 kr reserv upplöst för 1 fakturor');
  await go(BK);
  assert(await val('.bk-reserve') === '0,00', 'bokhandel: reserv efter avstämning');
  assert(await owner.locator('text=är avstämt').count() >= 1, 'bokhandel: kvartalet avstämt');
  log('Del 2: bokhandel och förlag – dagskassa med 6/25 % moms, förlagsfaktura med returreserv, returer mot och utöver reserven och kvartalsavstämning');

  // ================= Del 3: tvätteri och textilservice =================
  const TV = B + '/tvatteri';
  const recv = async (vals, prepay) => { await go(TV); const f = owner.locator('form.tv-new'); await fill(f, vals); if (prepay) await f.locator('input[name=prepay]').check(); await submit(f, 'Ta emot'); };
  await recv({ ticket: 'T1', customer: 'Eva', received_on: TODAY, gross: '250' }, true); await flash('Ordern är inlämnad och betald – moms 50,00 kr');
  await recv({ ticket: 'T2', customer: 'Olof', received_on: day(5), gross: '200' }, false); await flash('Ordern är inlämnad');
  await recv({ ticket: 'T3', customer: 'Kerstin', received_on: day(120), gross: '300' }, true); await flash('Ordern är inlämnad och betald – moms 60,00 kr');
  await recv({ ticket: 'T1', customer: 'Dubblett', received_on: TODAY, gross: '100' }, false); await flash('Lappnumret finns redan');
  const orow = (t) => owner.locator(`tr.tv-order[data-ticket="${t}"]`);
  await go(TV); await orow('T1').locator('button:has-text("Klar")').click(); await flash('Ordern är klar för uthämtning');
  await go(TV); assert((await orow('T1').getAttribute('data-waiting')) === '1', 'tvätteri: väntar på uthämtning');
  await orow('T1').locator('button:has-text("Hämtad")').click(); await flash('Ordern är uthämtad – förskottet är intäktsfört');
  await go(TV); await orow('T2').locator('button:has-text("Klar")').click(); await flash('Ordern är klar för uthämtning');
  await go(TV); await orow('T2').locator('button:has-text("Hämtad")').click(); await flash('Ordern är uthämtad och betald – 200,00 kr');
  await go(TV); await setHidden(orow('T3').locator('input[name=date]'), day(100)); await orow('T3').locator('button:has-text("Klar")').click(); await flash('Ordern är klar för uthämtning');
  await go(TV); await orow('T3').locator('button:has-text("Ej uthämtad")').click(); await flash('Ordern är avslutad som ej uthämtad – 240,00 kr intäktsfört');
  { await go(TV); const f = owner.locator('form.tv-rentalnew'); await fill(f, { customer: 'Verkstad AB', items: '20 arbetsjackor', monthly: '1000', start_on: day(60) }); await submit(f, 'Lägg till avtal'); }
  await flash('Hyresavtalet är tillagt');
  await go(TV); await owner.locator(`tr.tv-rental[data-customer="Verkstad AB"] button:has-text("Fakturera ${prev}")`).click(); await flash('Hyrtextilen är fakturerad – 1 250,00 kr inkl. moms');
  await go(TV);
  assert(await val('.tv-deferred') === '0,00', 'tvätteri: inga förskott kvar');
  assert(await orow('T3').locator('.tv-forfeited').count() === 1, 'tvätteri: ej uthämtad');
  log('Del 3: tvätteri och textilservice – ordrar med och utan förskott, klar och uthämtad, ej uthämtat efter 90 dagar och hyrtextil per månad');

  // ================= Del 4: livsmedelsbutik =================
  const LM = B + '/livsmedel';
  const lday = async (vals) => { await go(LM); const f = owner.locator('form.lm-day'); await fill(f, vals); await submit(f, 'Bokför dagskassa'); };
  await lday({ day: `${prev}-10`, food: '1120', other: '250', pant_in: '30', pant_out: '50', stakes: '200', payouts: '80' }); await flash('Dagskassan är bokförd – kassa 1 470,00 kr, moms 170,00 kr');
  await go(LM);
  assert(await val('.lm-pant-in') === '30,00' && await val('.lm-stakes') === '200,00', 'livsmedel: månadens pant och spel');
  await owner.locator('form.lm-pant button').click(); await flash('Avräkningen är bokförd – 20,00 kr att få');
  await lday({ day: `${prev}-11`, food: '100', pant_in: '10' }); await flash('Panten för månaden är redan avräknad');
  { await go(LM); const f = owner.locator('form.lm-agent'); await fill(f, { commission: '10', parcel: '25' }); await submit(f, 'Ombudsredovisning'); }
  await flash('Avräkningen är bokförd – 85,00 kr att betala');
  await lday({ day: `${prev}-10`, food: '1' }); await flash('Dagen är redan bokförd');
  await lday({ day: TODAY, food: '112' }); await flash('Dagskassan är bokförd – kassa 112,00 kr, moms 12,00 kr');
  await go(LM);
  assert(await owner.locator('.lm-pant-done').count() === 1 && await owner.locator('.lm-agent-done').count() === 1, 'livsmedel: avräkningar gjorda');
  log('Del 4: livsmedelsbutik – dagskassa med 12/25 % moms, pant utanför momsen med månadsavräkning och ombudsredovisning med momsfri spelprovision');

  // ================= Del 5: hundpensionat och djurdagis =================
  const DP = B + '/djurpension';
  const pet = async (vals) => { await go(DP); const f = owner.locator('form.dp-new'); await fill(f, vals); await submit(f, 'Lägg till djur'); await flash('Djuret är tillagt'); };
  await pet({ name: 'Rex', owner: 'Anna', vaccinated_until: day(-60), monthly: '2000' });
  await pet({ name: 'Bella', owner: 'Bo' });
  const sec = (n) => owner.locator(`section.dp-pet[data-name="${n}"]`);
  const pbook = async (n, vals) => { await go(DP); const f = sec(n).locator('form.dp-book'); await fill(f, vals); await submit(f, 'Boka pension'); };
  await pbook('Rex', { arrive: day(2), depart: day(-1), nightly: '250' }); await flash('Vistelsen är bokad – 750,00 kr');
  await pbook('Rex', { arrive: day(1), depart: day(-3), nightly: '250' }); await flash('Djuret är redan bokat de datumen');
  await pbook('Bella', { arrive: day(-2), depart: day(-5), nightly: '300' }); await flash('Vistelsen är bokad – 900,00 kr (vaccinationsintyg saknas)');
  const stay = (n) => owner.locator(`tr.dp-stay[data-name="${n}"]`);
  await go(DP);
  assert((await stay('Bella').getAttribute('data-missing')) === '1', 'djurpension: intyg saknas');
  await setHidden(stay('Rex').locator('input[name=date]').first(), day(2)); await stay('Rex').locator('button:has-text("Checka in")').click(); await flash('Djuret är incheckat');
  await go(DP); await stay('Bella').locator('button:has-text("Checka in")').click(); await flash('Bella saknar giltigt vaccinationsintyg för hela vistelsen');
  await go(DP); await stay('Rex').locator('button:has-text("Hämtad och betald")').click(); await flash('3 nätter är betalda – 750,00 kr, moms 150,00 kr');
  { await go(DP); const f = sec('Bella').locator('form.dp-vaccform'); await fill(f, { vaccinated_until: day(-30) }); await submit(f, 'Uppdatera intyg'); }
  await flash('Vaccinationsintyget är uppdaterat');
  await go(DP);
  assert((await stay('Bella').getAttribute('data-missing')) === '0', 'djurpension: intyg giltigt');
  await stay('Bella').locator('button:has-text("Checka in")').click(); await flash('Djuret är incheckat');
  { await go(DP); const f = sec('Rex').locator('form.dp-card'); await fill(f, { days: '10', gross: '2500' }); await submit(f, 'Sälj klippkort'); }
  await flash('Klippkortet är sålt – moms 500,00 kr');
  await go(DP); await sec('Rex').locator('button:has-text("Registrera dag")').click(); await flash('Dagisdagen är registrerad – 200,00 kr intäktsfört');
  await go(DP); await sec('Rex').locator(`button:has-text("Fakturera ${prev}")`).click(); await flash('Abonnemanget är fakturerat – 2 500,00 kr inkl. moms');
  await go(DP);
  assert(await val('.dp-deferred') === '1800,00', 'djurpension: förskott klippkort');
  log('Del 5: hundpensionat och djurdagis – bokning med krockkontroll, vaccinationskontroll vid incheckning, betalning per natt, klippkort och månadsabonnemang');

  await browser.close(); mailServer.close(); viesServer.close();
  console.log('Omgång 60: alla steg gick igenom');
})().catch((e) => { console.error(e); process.exit(1); });
