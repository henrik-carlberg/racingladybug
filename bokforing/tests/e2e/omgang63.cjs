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

  const B = await newCompany('Bank 63 AB', '560863000');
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

  const nextMonthEnd = (() => { const [y, m] = TODAY.split('-').map(Number); return iso(new Date(Date.UTC(y, m + 1, 0))); })();

  // ================= Del 1: bryggeri =================
  const BR = B + '/bryggeri';
  const batch = async (vals) => { await go(BR); const f = owner.locator('form.br-new'); await fill(f, vals); await submit(f, 'Ny batch'); };
  await batch({ name: 'IPA 1', style: 'IPA', abv: '6,5', planned_liters: '1000' }); await flash('Batchen IPA 1 är skapad');
  await batch({ name: 'IPA 1', abv: '5', planned_liters: '10' }); await flash('Det finns redan en batch med det namnet');
  await batch({ name: 'Lättöl 1', style: 'Lager', abv: '2,5', planned_liters: '500' }); await flash('Batchen Lättöl 1 är skapad');
  const bcard = (n) => owner.locator(`.br-batch[data-batch="${n}"]`);
  const cost = async (n, vals) => { await go(BR); const f = bcard(n).locator('form.br-cost'); await fill(f, vals); await submit(f, 'Lägg till kostnad'); };
  await cost('IPA 1', { description: 'Malt', gross: '12500', day: `${prev}-01` }); await flash('Bryggkostnaden 10 000,00 kr är bokförd');
  await cost('IPA 1', { description: 'Humle', gross: '2500', day: `${prev}-02` }); await flash('Bryggkostnaden 2 000,00 kr är bokförd');
  await cost('Lättöl 1', { description: 'Malt', gross: '1250', day: `${prev}-01` }); await flash('Bryggkostnaden 1 000,00 kr är bokförd');
  const pack = async (n, vals) => { await go(BR); const f = bcard(n).locator('form.br-package'); await fill(f, vals); await submit(f, 'Tappa'); };
  await pack('IPA 1', { produced_liters: '800', day: `${prev}-05`, best_before: nextMonthEnd }); await flash('Batchen är tappad – svinn 20 %');
  await pack('Lättöl 1', { produced_liters: '500', day: `${prev}-05`, best_before: `${prev}-10` }); await flash('Batchen är tappad – svinn 0 %');
  await go(BR);
  assert(nb(await bcard('IPA 1').innerText()).includes('Svinn20'), 'bryggeri: svinnvarning');
  assert(nb(await bcard('Lättöl 1').innerText()).includes('Bästföreharpasserat'), 'bryggeri: bäst före');
  const sale = async (n, vals) => { await go(BR); const f = bcard(n).locator('form.br-sale'); await fill(f, vals); await submit(f, 'Sälj'); };
  await sale('IPA 1', { customer: 'Krogen AB', liters: '900', beer_net: '1000', units: '0', day: `${prev}-20` }); await flash('Det finns bara 800 liter kvar');
  await sale('IPA 1', { customer: 'Krogen AB', liters: '100', beer_net: '4000', units: '200', pant_each: '1', day: `${prev}-20` }); await flash('Försäljningen är fakturerad – 5 250,00 kr');
  await sale('Lättöl 1', { customer: 'Butiken', liters: '300', beer_net: '3000', units: '0', day: `${prev}-20` }); await flash('Försäljningen är fakturerad – 3 750,00 kr');
  await go(BR);
  assert(await val('.br-batch[data-batch="IPA 1"] .br-left') === '700', 'bryggeri: kvar ' + await val('.br-batch[data-batch="IPA 1"] .br-left'));
  assert(await val('.br-pant') === '200,00', 'bryggeri: pantskuld');
  const tax = async (vals) => { await go(BR); const f = owner.locator('form.br-tax'); await fill(f, vals); await submit(f, 'Deklarera månaden'); };
  await tax({ period: TODAY.slice(0, 7), rate: '2,29' }); await flash('Månaden är inte slut än');
  await tax({ period: prev, rate: '2,29' }); await flash('Alkoholskatten 1 489,00 kr är bokförd');
  await tax({ period: prev, rate: '2,29' }); await flash('Månaden är redan deklarerad');
  await sale('IPA 1', { customer: 'Sen kund', liters: '10', beer_net: '400', units: '0', day: `${prev}-25` }); await flash('Alkoholskatten för månaden är redan deklarerad – välj ett senare datum');
  const pant = async (net) => { await go(BR); const f = owner.locator('form.br-settle'); await fill(f, { net }); await submit(f, 'Betala Returpack'); };
  await pant('300'); await flash('Beloppet är större än pantskulden');
  await pant('150'); await flash('Pantavräkningen 150,00 kr är bokförd');
  await go(BR);
  assert(await val('.br-pant') === '50,00' && await owner.locator('tr.br-return').count() === 1, 'bryggeri: pant och deklaration');
  log('Del 1: bryggeri – bryggkostnader till pågående tillverkning, tappning med svinn, försäljning med pant, alkoholskatt bara över 2,8 % och pantavräkning');

  // ================= Del 2: installation =================
  const IN = B + '/installation';
  const order = async (kind, vals) => { await go(IN); const f = owner.locator('form.in-new'); await f.locator('select[name=kind]').selectOption(kind); await fill(f, vals); await submit(f, 'Skapa order'); };
  await order('private', { customer: 'Eva Ek', rate: '600', markup_pct: '20', created_on: `${prev}-08` }); await flash('ROT kräver fastighetsbeteckning eller bostadsrättens lägenhetsnummer');
  await order('private', { customer: 'Eva Ek', property: 'Ek 1:23', pnr: '1234', rate: '600', markup_pct: '20', created_on: `${prev}-08` }); await flash('Ange köparens personnummer med tolv siffror');
  await order('private', { customer: 'Eva Ek', property: 'Ek 1:23', pnr: '19700101-1234', rate: '600', markup_pct: '20', created_on: `${prev}-08` }); await flash('Serviceordern är skapad');
  await order('builder', { customer: 'Bygg AB', rate: '700', markup_pct: '10', created_on: `${prev}-10` }); await flash('Serviceordern är skapad');
  await order('business', { customer: 'Gammal kund', rate: '500', markup_pct: '0', created_on: day(45) }); await flash('Serviceordern är skapad');
  const ocard = (c) => owner.locator(`.in-order[data-customer="${c}"]`);
  const line = async (c, kind, vals, onCall) => { await go(IN); const f = ocard(c).locator('form.in-line'); await f.locator('select[name=kind]').selectOption(kind); await fill(f, vals); if (onCall) await f.locator('input[name=on_call]').check(); await submit(f, 'Lägg till rad'); };
  await line('Eva Ek', 'hours', { qty: '4', description: 'Byte av elcentral', day: `${prev}-10` }); await flash('Timmarna är registrerade');
  await line('Eva Ek', 'hours', { qty: '2', description: 'Jourutryckning', day: `${prev}-11` }, true); await flash('Timmarna är registrerade');
  await line('Eva Ek', 'material', { amount: '1000', description: 'Elcentral', day: `${prev}-10` }); await flash('Materialet är registrerat');
  await line('Eva Ek', 'travel', { amount: '300', day: `${prev}-10` }); await flash('Resan är registrerad');
  await line('Eva Ek', 'hours', { qty: '30', day: `${prev}-10` }); await flash('Ange antal timmar (högst 24 per rad)');
  await line('Bygg AB', 'hours', { qty: '10', day: `${prev}-12` }); await flash('Timmarna är registrerade');
  await line('Bygg AB', 'material', { amount: '2000', day: `${prev}-12` }); await flash('Materialet är registrerat');
  await line('Gammal kund', 'hours', { qty: '1', day: day(40) }); await flash('Timmarna är registrerade');
  await go(IN);
  assert(await val('.in-order[data-customer="Eva Ek"] .in-net') === '5700,00' && await val('.in-order[data-customer="Bygg AB"] .in-net') === '9200,00', 'installation: ordersummor');
  assert(nb(await ocard('Gammal kund').innerText()).includes('Ingennyradpå30dagar'), 'installation: stillastående order');
  const wip = async (month) => { await go(IN); const f = owner.locator('form.in-wip'); await fill(f, { month }); await submit(f, 'Värdera månaden'); };
  await wip(prev); await flash('Pågående arbeten är värderade till 15 400,00 kr');
  await wip(prev); await flash('Pågående arbeten är redan värderade för den här eller en senare månad');
  await line('Eva Ek', 'travel', { amount: '100', day: `${prev}-28` }); await flash('Pågående arbeten är redan värderade för månaden – välj ett senare datum');
  await go(IN); await ocard('Eva Ek').locator('button:has-text("Fakturera order")').click(); await flash('Ordern är fakturerad – 7 125,00 kr, varav ROT 1 575,00 kr');
  await go(IN); await ocard('Bygg AB').locator('button:has-text("Fakturera order")').click(); await flash('Ordern är fakturerad – 9 200,00 kr');
  await go(IN);
  assert(await ocard('Eva Ek').locator('button:has-text("Fakturera order")').count() === 0 && await owner.locator('tr.in-wiprow').count() === 1, 'installation: fakturerade');
  log('Del 2: installation – serviceorder med jourpåslag och materialpåslag, ROT för privatperson, omvänd byggmoms, stillastående order och värdering av pågående arbeten');

  // ================= Del 3: ridskola och stall =================
  const RS = B + '/ridskola';
  { await go(RS); const f = owner.locator('form.rs-term'); await fill(f, { name: 'Höstterminen', starts: `${prev}-01`, ends: nextMonthEnd }); await submit(f, 'Ny termin'); }
  await flash('Terminen Höstterminen är skapad');
  const tcard = owner.locator('.rs-termcard[data-term="Höstterminen"]');
  const enroll = async (vals) => { await go(RS); const f = tcard.locator('form.rs-enroll'); await fill(f, vals); await submit(f, 'Fakturera terminsavgift'); };
  await enroll({ rider: 'Ida', gross: '3180', invoiced_on: `${prev}-01` }); await flash('Terminsavgiften är fakturerad – moms 180,00 kr');
  await enroll({ rider: 'Ola', gross: '3180', invoiced_on: TODAY }); await flash('Terminsavgiften är fakturerad – moms 180,00 kr');
  await enroll({ rider: 'Ida', gross: '3180', invoiced_on: TODAY }); await flash('Ryttaren är redan anmäld till terminen');
  await go(RS); await tcard.locator(`button:has-text("Intäktsför ${prev} 2 000,00 kr")`).click(); await flash('2 000,00 kr terminsavgifter är intäktsförda');
  await go(RS);
  assert(await val('.rs-termcard[data-term="Höstterminen"] .rs-left') === '4000,00', 'ridskola: kvar att intäktsföra');
  await tcard.locator('tr.rs-rider[data-rider="Ida"] button:text-is("Betald")').click(); await flash('Terminsavgiften 3 180,00 kr är betald');
  const horse = async (vals) => { await go(RS); const f = owner.locator('form.rs-horse'); await fill(f, vals); await submit(f, 'Ställ in häst'); };
  await horse({ name: 'Blixten', owner: 'Anna', fee: '5000', starts: `${prev}-01`, ends: day(3) }); await flash('Blixten är inackorderad');
  await horse({ name: 'Stjärna', owner: 'Per', fee: '4000', starts: `${prev}-01` }); await flash('Stjärna är inackorderad');
  const hcard = (n) => owner.locator(`.rs-horsecard[data-horse="${n}"]`);
  await go(RS);
  assert(nb(await hcard('Blixten').innerText()).includes('Avtalethargåttutmenhästenstårkvar') && !nb(await hcard('Stjärna').innerText()).includes('Avtalethargått'), 'ridskola: avtal slut');
  { await go(RS); const f = hcard('Blixten').locator('form.rs-extra'); await fill(f, { description: 'Hovslagare', gross: '625', day: `${prev}-15` }); await submit(f, 'Lägg till tillägg'); }
  await flash('Tillägget 625,00 kr är registrerat');
  const livery = async (n) => { await go(RS); const f = hcard(n).locator('form.rs-livery'); await fill(f, { month: prev }); await submit(f, 'Fakturera inackordering'); };
  await livery('Blixten'); await flash('Inackorderingen är fakturerad – 5 625,00 kr');
  await livery('Blixten'); await flash('Månaden är redan fakturerad för hästen');
  await livery('Stjärna'); await flash('Inackorderingen är fakturerad – 4 000,00 kr');
  { await go(RS); const f = hcard('Stjärna').locator('form.rs-livery'); await fill(f, { month: '2099-12' }); await submit(f, 'Fakturera inackordering'); }
  await flash('Inackordering faktureras för innevarande eller tidigare månader');
  { await go(RS); const f = hcard('Blixten').locator('form.rs-extra'); await fill(f, { description: 'Täcke', gross: '125', day: `${prev}-20` }); await submit(f, 'Lägg till tillägg'); }
  await flash('Månaden är redan fakturerad för hästen – välj ett senare datum');
  await go(RS); await hcard('Blixten').locator(`tr.rs-inv[data-month="${prev}"] button:text-is("Betald")`).click(); await flash('Inackorderingen 5 625,00 kr är betald');
  await go(RS); await hcard('Blixten').locator('button:has-text("Skriv ut ur stallet")').click(); await flash('Hästen är utskriven ur stallet');
  await go(RS);
  assert(!nb(await hcard('Blixten').innerText()).includes('Avtalethargått'), 'ridskola: utskriven');
  { await go(RS); const f = owner.locator('form.rs-feed'); await f.locator('select[name=horse_id]').selectOption({ label: 'Stjärna' }); await fill(f, { description: 'Hö', gross: '1250', day: TODAY }); await submit(f, 'Bokför foder'); }
  await flash('Fodret 1 000,00 kr är bokfört');
  log('Del 3: ridskola och stall – terminsavgifter 6 % fördelade över terminen, inackordering med tillägg 25 %, avtal som gått ut och foder per häst');

  // ================= Del 4: arkitektkontor =================
  const AR = B + '/arkitekt';
  const asg = async (vals) => { await go(AR); const f = owner.locator('form.ar-new'); await fill(f, vals); await submit(f, 'Skapa uppdrag'); };
  await asg({ client: 'Familjen Sjö', name: 'Villa Sjö' }); await flash('Uppdraget Villa Sjö är skapat');
  await asg({ client: 'Någon', name: 'Villa Sjö' }); await flash('Det finns redan ett uppdrag med det namnet');
  const acard = owner.locator('.ar-assignment[data-name="Villa Sjö"]');
  const phase = async (ph, pricing, vals) => { await go(AR); const f = acard.locator('form.ar-phase-new'); await f.locator('select[name=phase]').selectOption(ph); await f.locator('select[name=pricing]').selectOption(pricing); await fill(f, vals); await submit(f, 'Lägg till fas'); };
  await phase('construction', 'fixed', { fee: '50000' }); await flash('En fas med fast arvode behöver en timbudget för färdiggraden');
  await phase('sketch', 'fixed', { fee: '100000', budget_hours: '100' }); await flash('Fasen skiss är tillagd');
  await phase('system', 'hourly', { rate: '1000' }); await flash('Fasen systemhandling är tillagd');
  const pcard = (ph) => acard.locator(`.ar-phase[data-phase="${ph}"]`);
  const hours = async (ph, h) => { await go(AR); const f = pcard(ph).locator('form.ar-hours-form'); await fill(f, { person: 'Kim', hours: h }); await submit(f, 'Rapportera tid'); };
  await hours('sketch', '25'); await flash('Ange timmar (högst 24 per rad)');
  await hours('sketch', '20'); await flash('Timmarna är rapporterade');
  await hours('sketch', '5'); await flash('Timmarna är rapporterade');
  { await go(AR); const f = pcard('sketch').locator('form.ar-change'); await fill(f, { description: 'Extra fasadstudie', amount: '20000' }); await submit(f, 'Lägg till ÄTA'); }
  await flash('ÄTA 20 000,00 kr är tillagd');
  await go(AR);
  assert(await val('.ar-pending') === '30000,00', 'arkitekt: att avräkna ' + await val('.ar-pending'));
  { const f = owner.locator('form.ar-recognize'); await submit(f, 'Avräkna fasta faser'); } await flash('Avräkningen är bokförd: 30 000,00 kr');
  const inv = async (ph, net) => { await go(AR); const f = pcard(ph).locator('form.ar-invoice'); if (net) await fill(f, { net }); await f.locator('button').click(); await owner.waitForURL(/ok=|error=/); };
  await inv('sketch', '130000'); await flash('Det går bara att fakturera 120 000,00 kr till på fasen');
  await inv('sketch', '50000'); await flash('Fakturan 62 500,00 kr är bokförd');
  await hours('system', '8'); await flash('Timmarna är rapporterade');
  await hours('system', '4,5'); await flash('Timmarna är rapporterade');
  await inv('system'); await flash('Fakturan 15 625,00 kr är bokförd');
  await inv('system'); await flash('Det finns inga ofakturerade timmar');
  for (const h of ['24', '24', '24']) { await hours('sketch', h); await flash('Timmarna är rapporterade'); }
  await hours('sketch', '8'); await flash('Timmarna är rapporterade – fasen är över timbudgeten');
  await go(AR);
  assert(nb(await pcard('sketch').innerText()).includes('Övertimbudget') && await val('.ar-assignment[data-name="Villa Sjö"] .ar-phase[data-phase="sketch"] .ar-hours') === '105', 'arkitekt: över budget');
  await pcard('sketch').locator('button:has-text("Avsluta fas")').click(); await flash('Fasen skiss är avslutad');
  await go(AR); { const f = owner.locator('form.ar-recognize'); await submit(f, 'Avräkna fasta faser'); } await flash('Avräkningen är bokförd: 90 000,00 kr');
  await go(AR); { const f = owner.locator('form.ar-recognize'); await submit(f, 'Avräkna fasta faser'); } await flash('Det finns inget nytt att avräkna');
  log('Del 4: arkitektkontor – faser med fast arvode och löpande räkning, ÄTA, successiv vinstavräkning efter färdiggrad, delfakturering och timbudget');

  // ================= Del 5: catering =================
  const CT = B + '/catering';
  const ev = async (vals) => { await go(CT); const f = owner.locator('form.ct-new'); await fill(f, vals); await submit(f, 'Registrera beställning'); };
  await ev({ customer: 'Tom kund', event_date: day(-3), guests: '10', deposit_pct: '0' }); await flash('Beställningen har inga belopp');
  await ev({ customer: 'Företaget AB', event_date: day(-3), guests: '50', food: '10000', drinks: '2000', equipment: '1000', deposit_pct: '30' }); await flash('Beställningen är registrerad – 14 950,00 kr inkl. moms');
  await ev({ customer: 'Bröllop Ek', event_date: day(2), guests: '80', food: '20000', deposit_pct: '0' }); await flash('Beställningen är registrerad – 22 400,00 kr inkl. moms');
  const ccard = (c) => owner.locator(`.ct-event[data-customer="${c}"]`);
  await go(CT);
  assert(nb(await ccard('Företaget AB').innerText()).includes('Handpenningenärintebetald') && await ccard('Företaget AB').locator('form.ct-invoice').count() === 0, 'catering: handpenning saknas');
  await ccard('Företaget AB').locator('button:has-text("Handpenning 4 485,00 kr betald")').click(); await flash('Handpenningen 4 485,00 kr är bokförd');
  { await go(CT); const f = ccard('Bröllop Ek').locator('form.ct-cost'); await fill(f, { description: 'Kött och fisk', gross: '8960', day: TODAY }); await submit(f, 'Bokför råvaror'); }
  await flash('Råvarorna är bokförda – råvarukostnad 40 %');
  await go(CT);
  assert(await val('.ct-event[data-customer="Bröllop Ek"] .ct-pct') === '40' && nb(await ccard('Bröllop Ek').innerText()).includes('Högråvarukostnad'), 'catering: råvarukostnad');
  assert(!nb(await ccard('Företaget AB').innerText()).includes('Handpenningenärintebetald'), 'catering: handpenning betald');
  await ccard('Bröllop Ek').locator('button:has-text("Slutfakturera")').click(); await flash('Slutfakturan är bokförd – att betala 22 400,00 kr');
  { await go(CT); const f = ccard('Bröllop Ek').locator('form.ct-loss'); await fill(f, { description: 'Glas 20 st', amount: '500', day: TODAY }); await submit(f, 'Debitera förlust'); }
  await flash('Ersättningen 500,00 kr för förlorad utrustning är fakturerad');
  await go(CT);
  assert(nb(await ccard('Bröllop Ek').innerText()).includes('Glas20st500,00kr') && await ccard('Bröllop Ek').locator('form.ct-invoice').count() === 0, 'catering: slutfakturerad');
  log('Del 5: catering – beställning med mat 12 % och drycker/utrustning 25 %, handpenning med momsfördelning, råvarukostnad med varning, slutfaktura och förlorad utrustning');

  // Menyerna och att göra-listan
  await go(B);
  const home = nb(await owner.locator('body').innerText());
  assert(home.includes('Batchermedosåltölefterbästföre-datum') && home.includes('Serviceordrarsomståttstillai30dagar'), 'översikt: att göra');

  await browser.close(); mailServer.close(); viesServer.close();
  console.log('Omgång 63: alla steg gick igenom');
})().catch((e) => { console.error(e); process.exit(1); });
