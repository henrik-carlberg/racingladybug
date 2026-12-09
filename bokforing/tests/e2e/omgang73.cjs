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

  const B = await newCompany('Bank 73 AB', '560873000');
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
  const prevM = PREVEND.slice(0, 7);
  const homeHas = async (s) => { await go(B); return nb(await owner.locator('body').innerText()).includes(s); };

  // ================= Del 1: snickeri =================
  const SN = B + '/snickeri';
  await send(SN, 'form.sn-order', { customer: 'Familjen Ek', title: 'Ekbord', price: '10000', due_on: day(5) }, 'Registrera'); await flash('Ordern Ekbord är registrerad');
  assert(await homeHas('Snickeriordersompasseratleveransdatum'), 'översikt: försenad order');
  await send(SN, 'form.sn-buy', { what: 'Ekvirke', gross: '5000', rate: '25' }, 'Bokför inköp'); await flash('Inköpet är bokfört på lager – 4 000,00 kr exkl. moms');
  const so = 'div.sn-open[data-title="Ekbord"]';
  await send(SN, `${so} form.sn-advance`, { gross: '5000' }, 'Bokför förskott'); await flash('Förskottet är bokfört – moms 1 000,00 kr');
  await send(SN, `${so} form.sn-advance`, { gross: '10000' }, 'Bokför förskott'); await flash('Förskotten blir större än orderns pris 10000,00 kr exkl. moms');
  await send(SN, `${so} form.sn-issue`, { what: 'Ekskivor', amount: '3000' }, 'Ta från lager'); await flash('Materialet är fört till ordern – 3 000,00 kr');
  await send(SN, `${so} form.sn-issue`, { what: 'Ekskivor', amount: '2000' }, 'Ta från lager'); await flash('Lagret är värt 1000,00 kr');
  await send(SN, `${so} form.sn-work`, { hours: '0', rate: '400' }, 'Bokför timmar'); await flash('Ange timmar (0–1000)');
  await send(SN, `${so} form.sn-work`, { hours: '7,5', rate: '400' }, 'Bokför timmar'); await flash('Arbetet är aktiverat på ordern – 3 000,00 kr');
  await send(SN, 'form.sn-waste', { what: 'Spill', amount: '500', day: day(10) }, 'Bokför svinn'); await flash(`Senaste lagerhändelsen är ${TODAY}`);
  await send(SN, 'form.sn-waste', { what: 'Spill', amount: '500' }, 'Bokför svinn'); await flash('Svinnet är bokfört – 500,00 kr');
  await go(SN); assert(await val('.sn-stock') === '500,00', 'snickeri: lager ' + await val('.sn-stock'));
  await send(SN, `${so} form.sn-deliver`, { day: day(2) }, 'Levererad'); await flash(`Senaste händelsen på ordern är ${TODAY}`);
  await send(SN, `${so} form.sn-deliver`, {}, 'Levererad'); await flash('Ordern är levererad – faktura 7 500,00 kr, täckningsbidrag 4 000,00 kr');
  await go(SN); assert(await val('tr.sn-done-row[data-title="Ekbord"] .sn-margin') === '4000,00' && await owner.locator(so).count() === 0, 'snickeri: täckningsbidrag');
  log('Del 1: snickeri – förskott med moms vid betalning, material från lager och timmar som pågående arbete, svinn och leverans där förskottet räknas av');

  // ================= Del 2: studio =================
  const RS = B + '/studio';
  await send(RS, 'form.rs-package', { client: 'Bandet', hours: '10', gross: '5000' }, 'Sälj timpaket'); await flash('Timpaketet är sålt – moms 1 000,00 kr');
  await send(RS, 'form.rs-session', { client: 'Rapparen', hours: '2,5', rate: '800' }, 'Bokför'); await flash('Studiotiden är bokförd – 2 000,00 kr exkl. moms');
  await send(RS, 'form.rs-session', { client: 'Rapparen', hours: '1,3', rate: '800' }, 'Bokför'); await flash('Ange timmar i hela eller halva timmar');
  await send(RS, 'form.rs-session', { client: 'Bandet', hours: '3', package_id: 'Bandet' }, 'Bokför'); await flash('Studiotiden är bokförd – 1 200,00 kr exkl. moms');
  await send(RS, 'form.rs-session', { client: 'Bandet', hours: '8', package_id: 'Bandet' }, 'Bokför'); await flash('Timpaketet har 7 timmar kvar');
  await go(RS); assert(await val('tr.rs-package-row[data-client="Bandet"] .rs-left') === '7', 'studio: timmar kvar');
  await send(RS, 'form.rs-show', { name: 'Morgonpodden' }, 'Lägg till'); await flash('Podden Morgonpodden är tillagd');
  await send(RS, 'form.rs-show', { name: 'Morgonpodden' }, 'Lägg till'); await flash('Det finns redan en podd som heter Morgonpodden');
  const spon = (vals) => send(RS, 'form.rs-sponsor', { show_id: 'Morgonpodden', sponsor: 'Kaffebolaget', episode: '12', gross: '2500', paid_on: day(40), ...vals }, 'Bokför sponsring');
  await spon({}); await flash('Sponsringen är bokförd – moms 500,00 kr');
  await spon({}); await flash('Kaffebolaget sponsrar redan Morgonpodden avsnitt 12');
  assert(await homeHas('Betaldsponsringföravsnittsomintepublicerats'), 'översikt: opublicerad sponsring');
  await send(RS, 'tr.rs-sponsor-row[data-episode="12"] form.rs-publish', {}, 'Publicerat'); await flash('Avsnittet är publicerat – 2 000,00 kr är intäktsfört');
  await send(RS, 'tr.rs-show-row[data-name="Morgonpodden"] form.rs-cost', { what: 'Klippning', gross: '1250', rate: '25' }, 'Bokför'); await flash('Kostnaden är bokförd – 1 000,00 kr exkl. moms');
  await go(RS); assert(await val('tr.rs-show-row[data-name="Morgonpodden"] .rs-result') === '1000,00', 'studio: resultat per podd');
  log('Del 2: studio – studiotimmar, timpaket som intäktsförs per använd timme, sponsring som intäktsförs vid publicering och resultat per podd');

  // ================= Del 3: översättning =================
  const OT = B + '/oversattning';
  const job = (vals) => send(OT, 'form.ot-job', vals, 'Registrera');
  await job({ customer: 'Byrån AB', market: 'se', pair: 'sv-en', unit: 'word', qty: '10000', unit_price: '1,20', due_on: day(3) }); await flash('Uppdraget är registrerat – 12 000,00 kr exkl. moms');
  await job({ customer: 'Agentur GmbH', market: 'eu', pair: 'de-sv', unit: 'hour', qty: '10', unit_price: '800' }); await flash('Ange kundens momsregistreringsnummer i ett annat EU-land');
  await job({ customer: 'Agentur GmbH', market: 'eu', vat_no: 'DE123456789', pair: 'de-sv', unit: 'hour', qty: '10', unit_price: '800' }); await flash('Uppdraget är registrerat – 8 000,00 kr exkl. moms');
  await job({ customer: 'Corp Inc', market: 'world', pair: 'svenska', unit: 'word', qty: '5000', unit_price: '1' }); await flash('Ange språkpar som sv-en');
  await job({ customer: 'Corp Inc', market: 'world', pair: 'en-sv', unit: 'word', qty: '5000', unit_price: '1' }); await flash('Uppdraget är registrerat – 5 000,00 kr exkl. moms');
  assert(await homeHas('Översättningsuppdragattfaktureraefterleveransdatum'), 'översikt: försenat uppdrag');
  const oo = (c) => `div.ot-open[data-customer="${c}"]`;
  await send(OT, `${oo('Byrån AB')} form.ot-cost`, { translator: 'Anna Översättare', gross: '6250', rate: '25' }, 'Bokför översättare'); await flash('Översättarens faktura är bokförd – 5 000,00 kr exkl. moms');
  await send(OT, `${oo('Byrån AB')} form.ot-invoice`, {}, 'Fakturera'); await flash('Uppdraget är fakturerat – moms 3 000,00 kr');
  await send(OT, `${oo('Agentur GmbH')} form.ot-invoice`, {}, 'Fakturera'); await flash('Uppdraget är fakturerat utan moms');
  await send(OT, `${oo('Corp Inc')} form.ot-invoice`, {}, 'Fakturera'); await flash('Uppdraget är fakturerat utan moms');
  await go(OT); assert(await val('tr.ot-done-row[data-customer="Byrån AB"] .ot-margin') === '7000,00' && await val('tr.ot-pair-row[data-pair="sv-en"] .ot-pct') === '58,3', 'översättning: marginal ' + await val('tr.ot-pair-row[data-pair="sv-en"] .ot-pct'));
  log('Del 3: översättning – uppdrag per ord och timme, frilansare, moms efter kundens land (Sverige, EU ruta 39, utanför EU ruta 40) och marginal per språkpar');

  // ================= Del 4: padel =================
  const PD = B + '/padel';
  await send(PD, 'form.pd-court', { name: 'Bana 1', hours_per_week: '70' }, 'Lägg till'); await flash('Banan Bana 1 är tillagd');
  await send(PD, 'form.pd-court', { name: 'Bana 1', hours_per_week: '70' }, 'Lägg till'); await flash('Det finns redan en bana som heter Bana 1');
  const pbook = (vals) => send(PD, 'form.pd-book', { court_id: 'Bana 1', day: TODAY, ...vals }, 'Boka');
  await pbook({ slot: '18:00', player: 'Kalle', gross: '424' }); await flash('Bokningen är registrerad – 424,00 kr');
  await pbook({ slot: '18:00', player: 'Olle', gross: '424' }); await flash(`Bana 1 är redan bokad ${TODAY} 18:00`);
  await pbook({ slot: '25:00', player: 'Olle', gross: '424' }); await flash('Ange tiden som TT:MM');
  await send(PD, 'form.pd-card', { member: 'Lisa', clips: '10', gross: '1060' }, 'Sälj klippkort'); await flash('Klippkortet är sålt – moms 60,00 kr');
  await pbook({ slot: '19:00', player: 'Lisa', card_id: 'Lisa' }); await flash('Bokningen är registrerad med klippkort');
  await go(PD); assert(await val('tr.pd-card-row[data-member="Lisa"] .pd-used') === '1/10' && await val('tr.pd-court-row[data-name="Bana 1"] .pd-pct') === '0,6', 'padel: klipp och beläggning ' + await val('tr.pd-court-row .pd-pct'));
  await send(PD, 'form.pd-day', { course: '1060', shop: '1250', cafe: '1120' }, 'Bokför'); await flash('Dagskassan är bokförd – moms 430,00 kr');
  await send(PD, 'form.pd-member', { member: 'Erik', start_month: '2025-01', months: '12', gross: '1272' }, 'Bokför'); await flash('Medlemskapet kan inte börja före betalmånaden');
  await send(PD, 'form.pd-member', { member: 'Erik', start_month: prevM, months: '12', gross: '1272', paid_on: day(DOM + 2) }, 'Bokför'); await flash('Medlemskapet är bokfört – moms 72,00 kr');
  assert(await homeHas('Medlemsavgifterattintäktsföra'), 'översikt: medlemsavgifter');
  await send(PD, 'form.pd-recognize', {}, 'Intäktsför'); await flash('Medlemsavgifterna är intäktsförda – 100,00 kr');
  await go(PD); assert(await val('tr.pd-member-row[data-member="Erik"] .pd-recognized') === '100,00' && await owner.locator('form.pd-recognize').count() === 0, 'padel: intäktsfört');
  log('Del 4: padel – banbokning 6 % utan dubbelbokning, klippkort, dagskassa 6/25/12 %, medlemskap som intäktsförs månadsvis och beläggning per bana');

  // ================= Del 5: cykel =================
  const CY = B + '/cykel';
  await send(CY, 'form.cy-day', { repair: '1060', sales: '1250' }, 'Bokför'); await flash('Dagskassan är bokförd – moms 310,00 kr');
  await send(CY, 'form.cy-day', { repair: '100' }, 'Bokför'); await flash(`Dagskassan för ${TODAY} är redan bokförd`);
  await send(CY, 'form.cy-bike', { name: 'Stadscykel 1', gross: '4500', rate: '25', acquired_on: day(DOM + 40) }, 'Bokför köp'); await flash('Hyrcykeln är bokförd – 3 600,00 kr');
  await send(CY, 'form.cy-bike', { name: 'Stadscykel 1', gross: '4500', rate: '25' }, 'Bokför köp'); await flash('Det finns redan en hyrcykel som heter Stadscykel 1');
  await send(CY, 'form.cy-dep', {}, 'Skriv av'); await flash('Avskrivningen är bokförd – 200,00 kr');
  await go(CY); assert(await val('tr.cy-bike-row[data-name="Stadscykel 1"] .cy-book') === '3400,00', 'cykel: bokfört värde');
  await send(CY, 'form.cy-rent', { bike_id: 'Stadscykel 1', customer: 'Turist', days: '2', gross: '500', deposit: '1000', from_day: day(5) }, 'Hyr ut'); await flash('Uthyrningen är bokförd – moms 100,00 kr');
  await go(CY); assert(await owner.locator('form.cy-rent').count() === 0, 'cykel: uthyrd');
  assert(await homeHas('Hyrcyklarsomintelämnatstillbakaitid'), 'översikt: försenad hyrcykel');
  const ret = 'tr.cy-rental-row[data-customer="Turist"] form.cy-return';
  await send(CY, ret, { kept: '1500' }, 'Återlämnad'); await flash('Depositionen är 1000,00 kr');
  await send(CY, ret, { kept: '300' }, 'Återlämnad'); await flash('Cykeln är återlämnad – 700,00 kr återbetalas');
  log('Del 5: cykel – reparationer 6 % och försäljning 25 %, hyrcyklar med avskrivning, uthyrning med deposition och skadeavdrag utan moms');

  // ================= Del 6: momsrutor =================
  await go(`${B}/rapporter/moms?from=${MONTHSTR}-01&to=${TODAY}`);
  await owner.locator('details.vat-sales summary').click();
  const vb = async (a) => nb(await owner.locator(`tr.vat-sale[data-account="${a}"] .vat-sale-box`).innerText());
  for (const [a, b] of [[3261, '05'], [3262, '05'], [3263, '05'], [3264, '05'], [3265, '39'], [3266, '40'], [3267, '05'], [3268, '05'], [3269, '05'], [3270, '05'], [3271, '05'], [3272, '05'], [3274, 'Utanför']]) assert(await vb(a) === b, `moms: konto ${a} i ruta ${await vb(a)}`);
  const boxAmt = async (b) => nb(await owner.locator('tr', { has: owner.locator(`td:text-is("${b}")`) }).first().locator('td.num').innerText());
  assert(await boxAmt('39') === '8000' && await boxAmt('40') === '5000', 'moms: ruta 39 ' + await boxAmt('39') + ' ruta 40 ' + await boxAmt('40'));
  log('Del 6: momsdeklarationen – översättning till EU-företag i ruta 39 och utanför EU i ruta 40, skadeersättning utanför och branschkontona i ruta 05');

  await go(B);
  const home = nb(await owner.locator('body').innerText());
  for (const s of ['Snickeriordersompasseratleveransdatum', 'Betaldsponsringföravsnittsomintepublicerats', 'Översättningsuppdragattfaktureraefterleveransdatum', 'Medlemsavgifterattintäktsföra', 'Hyrcyklarsomintelämnatstillbakaitid']) assert(!home.includes(s), 'översikt kvar: ' + s);

  await browser.close(); mailServer.close(); viesServer.close();
  console.log('Omgång 73: alla steg gick igenom');
})().catch((e) => { console.error(e); process.exit(1); });
