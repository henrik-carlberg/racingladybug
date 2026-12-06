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

  const B = await newCompany('Bank 59 AB', '560859000');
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

  // ================= Del 1: gym och träningscenter =================
  const GY = B + '/gym';
  const sell = async (member, months, start, price) => {
    await go(GY); const f = owner.locator('form:has(button:has-text("Sälj gymkort"))');
    await fill(f, { member, months, start_on: start, price }); await f.locator('button:has-text("Sälj gymkort")').click(); await owner.waitForURL(/ok=|error=/);
  };
  await sell('Anna Aktiv', '12', day(75), '5300'); await flash('Gymkortet är sålt – moms 6 % 300,00 kr');
  await sell('Bo Bänk', '12', day(340), '5300'); await flash('Gymkortet är sålt');
  await go(GY);
  assert((await owner.locator('tr.gy-member[data-member="Bo Bänk"]').getAttribute('data-expiring')) === '1', 'gym: kort som går ut');
  assert((await owner.locator('tr.gy-member[data-member="Anna Aktiv"]').getAttribute('data-expiring')) === '0', 'gym: nytt kort går inte ut');
  await owner.locator('tr.gy-member[data-member="Anna Aktiv"] button:has-text("Intäktsför 2 mån")').click(); await flash('833,33 kr är intäktsfört');
  await go(GY); const endBefore = await owner.locator('tr.gy-member[data-member="Anna Aktiv"] .gy-end').innerText();
  await owner.locator('tr.gy-member[data-member="Anna Aktiv"] button:has-text("Uppehåll")').click(); await flash('Uppehållet är registrerat');
  await go(GY); const endAfter = await owner.locator('tr.gy-member[data-member="Anna Aktiv"] .gy-end').innerText();
  assert(endAfter > endBefore, `gym: uppehåll förlänger (${endBefore} → ${endAfter})`);
  await owner.locator('tr.gy-member[data-member="Anna Aktiv"] button:has-text("Säg upp")').click(); await flash('Kortet är uppsagt – återbetalning 3 975,00 kr');
  await go(GY);
  assert(nb(await owner.locator('tr.gy-member[data-member="Anna Aktiv"] .gy-left').innerText()) === '0', 'gym: inga månader kvar');
  { const f = owner.locator('form:has(button:has-text("Sälj PT-klippkort"))'); await fill(f, { member: 'Cia Coach', sessions: '10', price: '5000' }); await f.locator('button:has-text("Sälj PT-klippkort")').click(); }
  await flash('PT-klippkortet är sålt – moms 25 % 1 000,00 kr');
  await go(GY); { const r = owner.locator('tr.gy-pt[data-member="Cia Coach"]'); await r.locator('input[name=count]').fill('3'); await r.locator('button:has-text("Registrera pass")').click(); }
  await flash('1 200,00 kr är intäktsfört för passen');
  await go(GY);
  assert(nb(await owner.locator('.gy-pt-deferred').innerText()) === '2800,00', 'gym: PT-förskott');
  assert(nb(await owner.locator('.gy-deferred').innerText()) === '5000,00', 'gym: förskott kvar för Bo Bänk');
  log('Del 1: gym och träningscenter – gymkort med 6 % moms som förskott, intäkt per månad, uppehåll, uppsägning med återbetalning och PT-klippkort med 25 %');

  // ================= Del 2: camping och stugby =================
  const CP = B + '/camping';
  const unit = async (code, kind, price) => {
    await go(CP); const f = owner.locator('form:has(button:has-text("Lägg till plats"))');
    await fill(f, { code, price }); await f.locator('select[name=kind]').selectOption(kind); await f.locator('button:has-text("Lägg till plats")').click(); await flash('Platsen är tillagd');
  };
  await unit('C1', 'cabin', '1120'); await unit('P1', 'pitch', '300'); await unit('S1', 'season', '15000');
  const book = async (code, guest, arrive, depart) => {
    await go(CP); const r = owner.locator(`tr.cp-unit[data-code="${code}"]`);
    await fill(r, { guest, arrive, depart }); await r.locator('button:has-text("Boka")').click(); await owner.waitForURL(/ok=|error=/);
  };
  await book('C1', 'Familjen Ek', day(3), day(-1)); await flash('Bokningen är registrerad – 4 480,00 kr inkl. moms');
  await book('C1', 'Krock Krocksson', day(0), day(-2)); await flash('Platsen är redan bokad de datumen');
  await book('P1', 'Tältaren', day(-3), day(-5)); await flash('Bokningen är registrerad – 600,00 kr');
  await book('S1', 'Säsongs-Sven', day(30), day(-120)); await flash('Bokningen är registrerad – 15 000,00 kr');
  await go(CP);
  assert((await owner.locator('tr.cp-booking[data-guest="Tältaren"]').getAttribute('data-unpaid')) === '1', 'camping: obetald inför ankomst');
  await owner.locator('tr.cp-booking[data-guest="Familjen Ek"] button:has-text("Betald")').click(); await flash('Förskottet är bokfört – moms 12 % 480,00 kr');
  await go(CP); await owner.locator('tr.cp-booking[data-guest="Familjen Ek"] button:has-text("Intäktsför")').click(); await flash('3 000,00 kr logi är intäktsfört');
  await go(CP); await owner.locator('tr.cp-booking[data-guest="Tältaren"] button:has-text("Betald")').click(); await flash('moms 12 % 64,29 kr');
  await go(CP); { const r = owner.locator('tr.cp-booking[data-guest="Tältaren"]'); await r.locator('input[name=fee]').fill('100'); await r.locator('button:has-text("Avboka")').click(); }
  await flash('Bokningen är avbokad – återbetalning 500,00 kr');
  await go(CP); { const r = owner.locator('tr.cp-booking[data-guest="Säsongs-Sven"]'); await fill(r, { reading_from: '1000', reading_to: '1250', kwh_price: '2' }); await r.locator('button:has-text("Fakturera el")').click(); }
  await flash('El 250 kWh är fakturerad – 625,00 kr inkl. moms');
  await go(CP); { const r = owner.locator('tr.cp-booking[data-guest="Säsongs-Sven"]'); await fill(r, { reading_to: '1200', kwh_price: '2' }); await r.locator('button:has-text("Fakturera el")').click(); }
  await flash('Mätarställningen måste vara högre än 1250');
  await go(CP);
  assert(nb(await owner.locator('.cp-deferred').innerText()) === '1000,00', 'camping: förskott kvar');
  assert(await owner.locator('tr.cp-booking[data-guest="Tältaren"] .cp-cancelled').count() === 1, 'camping: avbokad');
  log('Del 2: camping och stugby – bokning med krockkontroll, förskott med 12 % moms, intäkt per natt, avbokning med momsfri avgift och el per mätare');

  // ================= Del 3: veterinärklinik =================
  const VT = B + '/veterinar';
  const patient = async (vals) => { await go(VT); const f = owner.locator('form:has(button:has-text("Lägg till patient"))'); await fill(f, vals); await f.locator('button:has-text("Lägg till patient")').click(); await flash('Patienten är tillagd'); };
  await patient({ owner: 'Olle Ägare', animal: 'Fido', species: 'Hund', insurer: 'Djurförsäkring A', fixed_excess: '1500', excess_pct: '20' });
  await patient({ owner: 'Maja Ägare', animal: 'Misse', species: 'Katt', insurer: 'Djurförsäkring B', fixed_excess: '0', excess_pct: '0' });
  const visit = async (animal, d, services, drugs) => {
    await go(VT); const r = owner.locator(`tr.vt-patient[data-animal="${animal}"]`);
    await fill(r, { visit_on: d, services, drugs }); await r.locator('button:has-text("Bokför besök")').click(); await owner.waitForURL(/ok=|error=/);
  };
  await visit('Fido', TODAY, '3000', '1000'); await flash('Besöket är bokfört – 5 000,00 kr, djurägaren 2 200,00 kr, försäkringsbolaget 2 800,00 kr');
  await visit('Misse', day(40), '2000', ''); await flash('djurägaren 0,00 kr, försäkringsbolaget 2 500,00 kr');
  await go(VT);
  assert((await owner.locator('tr.vt-visit[data-animal="Misse"]').getAttribute('data-late')) === '1', 'vet: sen försäkringsersättning');
  assert(nb(await owner.locator('.vt-insurer-open').innerText()) === '5300,00', 'vet: fordran försäkringsbolag');
  await owner.locator('tr.vt-visit[data-animal="Fido"] td:nth-child(4) button:has-text("Betald")').click(); await flash('Inbetalningen 2 200,00 kr är bokförd');
  await go(VT); await owner.locator('tr.vt-visit[data-animal="Fido"] button:has-text("Ersättning mottagen")').click(); await flash('Inbetalningen 2 800,00 kr är bokförd');
  await go(VT); await owner.locator('tr.vt-visit[data-animal="Misse"] button:has-text("Nekad")').click(); await flash('2 500,00 kr är flyttat till djurägaren');
  await go(VT);
  assert(nb(await owner.locator('.vt-insurer-open').innerText()) === '0,00', 'vet: inga öppna försäkringsfordringar');
  assert(nb(await owner.locator('.vt-owner-open').innerText()) === '2500,00', 'vet: djurägaren ska betala');
  assert(await owner.locator('tr.vt-visit[data-animal="Misse"] .vt-denied').count() === 1, 'vet: nekad');
  log('Del 3: veterinärklinik – besök med 25 % moms, självrisk och direktreglering, betalningar och nekad ersättning som flyttas till djurägaren');

  // ================= Del 4: biograf och teater =================
  const CI = B + '/biograf';
  { await go(CI); const f = owner.locator('form.ci-new'); await fill(f, { title: 'Stjärnfall', distributor: 'Filmbolaget', rental_pct: '45', min_guarantee: '2000' }); await f.locator('button:has-text("Lägg till")').click(); await flash('Filmen är tillagd'); }
  const monday = (() => { const d = new Date(TODAY + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) - 7); return d.toISOString().slice(0, 10); })();
  const tuesday = (() => { const d = new Date(monday + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); })();
  const screen = async (d, vals) => { await go(CI); const f = owner.locator('section.ci-film[data-title="Stjärnfall"] form.ci-screen'); await fill(f, { day: d, ...vals }); await f.locator('button:has-text("Bokför föreställning")').click(); await owner.waitForURL(/ok=|error=/); };
  await screen(tuesday, { tickets: '100', ticket_gross: '10600', kiosk12: '1120', kiosk25: '1250' }); await flash('Föreställningen är bokförd – 12 970,00 kr, varav moms 970,00 kr');
  await go(CI);
  { const w = owner.locator(`tr.ci-week[data-week="${monday}"]`); assert((await w.getAttribute('data-due')) === '1', 'biograf: vecka att avräkna'); assert(nb(await w.locator('.ci-rental').innerText()) === '4500,00', 'biograf: filmhyra 45 %');
    await w.locator('button:has-text("Avräkna vecka")').click(); }
  await flash('Filmhyran 4 500,00 kr plus moms 1 125,00 kr är bokförd');
  await screen(tuesday, { tickets: '10', ticket_gross: '1060' }); await flash('Veckan är redan avräknad mot distributören');
  await screen(TODAY, { tickets: '5', ticket_gross: '530' }); await flash('Föreställningen är bokförd – 530,00 kr, varav moms 30,00 kr');
  await go(CI);
  { const w = owner.locator('tr.ci-week[data-due="0"]').first(); assert(await w.count() === 1, 'biograf: pågående vecka'); }
  assert(nb(await owner.locator(`tr.ci-week[data-week="${monday}"] .ci-rental`).innerText()) === '4500,00', 'biograf: avräknad hyra');
  log('Del 4: biograf och teater – biljetter med 6 % och kiosk med 12/25 % moms, filmhyra i procent med minimigaranti och spärrad vecka efter avräkning');

  // ================= Del 5: parkeringsbolag =================
  const PK = B + '/parkering';
  const prev = (() => { const [y, m] = TODAY.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; })();
  { await go(PK); const f = owner.locator('form:has(button:has-text("Lägg till område"))'); await fill(f, { name: 'Centrum', landowner: 'Fastighets AB', rent_pct: '30' }); await f.locator('button:has-text("Lägg till område")').click(); await flash('Området är tillagt'); }
  const pday = async (d, gross) => { await go(PK); const r = owner.locator('tr.pk-area[data-name="Centrum"] form:has(button:has-text("Bokför dag"))'); await fill(r, { day: d, gross }); await r.locator('button:has-text("Bokför dag")').click(); await owner.waitForURL(/ok=|error=/); };
  await pday(`${prev}-15`, '1250'); await flash('Dagens P-avgifter är bokförda – moms 250,00 kr');
  await pday(`${prev}-15`, '100'); await flash('Dagen är redan bokförd för området');
  await go(`${PK}?month=${prev}`);
  { const r = owner.locator('tr.pk-area[data-name="Centrum"]'); assert(nb(await r.locator('.pk-net').innerText()) === '1000,00', 'parkering: nettointäkt'); assert(nb(await r.locator('.pk-rent').innerText()) === '300,00', 'parkering: markhyra');
    await r.locator(`button:has-text("Bokför markhyra ${prev}")`).click(); }
  await flash('Markhyran 300,00 kr är bokförd');
  await pday(`${prev}-16`, '500'); await flash('Månaden är redan avräknad mot markägaren');
  await pday(TODAY, '625'); await flash('moms 125,00 kr');
  const area = async () => { await go(PK); const r = owner.locator('tr.pk-area[data-name="Centrum"]'); await r.locator('summary').click(); return r; };
  { const r = await area(); const f = r.locator('form:has(button:has-text("Sälj månadskort"))'); await fill(f, { holder: 'Pendlar-Per', months: '3', start_on: day(40), gross: '3750' }); await f.locator('button:has-text("Sälj månadskort")').click(); }
  await flash('Månadskortet är sålt – moms 750,00 kr');
  await go(PK); await owner.locator('tr.pk-permit[data-holder="Pendlar-Per"] button:has-text("Intäktsför")').click(); await flash('1 000,00 kr är intäktsfört');
  { const r = await area(); const f = r.locator('form:has(button:has-text("Utfärda kontrollavgift"))'); await fill(f, { reg: 'abc123', issued_on: day(100), amount: '500' }); await f.locator('button:has-text("Utfärda kontrollavgift")').click(); }
  await flash('Kontrollavgiften är bokförd utan moms');
  { const r = await area(); const f = r.locator('form:has(button:has-text("Utfärda kontrollavgift"))'); await fill(f, { reg: 'XYZ789', issued_on: TODAY, amount: '300' }); await f.locator('button:has-text("Utfärda kontrollavgift")').click(); }
  await flash('Kontrollavgiften är bokförd utan moms');
  await go(PK);
  assert(await owner.locator('tr.pk-fine[data-reg="XYZ789"] button:has-text("Skriv av")').count() === 0, 'parkering: ny avgift kan inte skrivas av');
  await owner.locator('tr.pk-fine[data-reg="ABC123"] button:has-text("Skriv av")').click(); await flash('500,00 kr är avskrivet');
  await go(PK); await owner.locator('tr.pk-fine[data-reg="XYZ789"] button:has-text("Betald")').click(); await flash('Inbetalningen 300,00 kr är bokförd');
  await go(PK);
  assert(await owner.locator('tr.pk-fine[data-reg="ABC123"] .pk-written-off').count() === 1, 'parkering: avskriven');
  log('Del 5: parkeringsbolag – P-avgifter per dag, markhyra i procent med spärrad månad, månadskort som periodiseras och kontrollavgifter utan moms med avskrivning');

  await browser.close(); mailServer.close(); viesServer.close();
  console.log('Omgång 59: alla steg gick igenom');
})().catch((e) => { console.error(e); process.exit(1); });
