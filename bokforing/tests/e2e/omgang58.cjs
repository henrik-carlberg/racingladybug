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

  const B = await newCompany('Bank 58 AB', '560858000');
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

  // ================= Del 1: trafikskola =================
  const DS = B + '/trafikskola';
  const pkg = async (student, lessons, price) => {
    await go(DS); const f = owner.locator('form.ds-new');
    await f.locator('input[name=student]').fill(student); await f.locator('input[name=lessons]').fill(lessons); await f.locator('input[name=price]').fill(price);
    await f.locator('button:has-text("Sälj paket")').click();
  };
  await pkg('Lisa Lärling', '10', '10000'); await flash('Paketet är sålt – moms 2 000,00 kr, resten är förskott tills lektionerna körs');
  await go(DS);
  { const r = owner.locator('tr.ds-pkg[data-student="Lisa Lärling"]'); await r.locator('form:has(button:has-text("Kör lektion")) input[name=count]').fill('3'); await r.locator('button:has-text("Kör lektion")').click(); }
  await flash('2 400,00 kr är intäktsfört – 7 lektioner kvar');
  await go(DS);
  await owner.locator('tr.ds-pkg[data-student="Lisa Lärling"] button:has-text("Återbetala")').click(); await flash('7 000,00 kr är återbetalt, varav moms 1 400,00 kr');
  await pkg('Olle Övningsförare', '5', '4000'); await flash('Paketet är sålt');
  await go(DS);
  assert(nb(await owner.locator('.ds-liability').innerText()) === '4000,00', 'trafikskola: skuld till elever');
  assert((await owner.locator('.ds-left').innerText()) === '5', 'trafikskola: lektioner kvar');
  { const r = owner.locator('tr.ds-pkg[data-student="Olle Övningsförare"]'); await r.locator('form:has(button:has-text("Kör lektion")) input[name=count]').fill('6'); await r.locator('button:has-text("Kör lektion")').click(); }
  await flash('Bara 5 lektioner kvar i paketet');
  log('Del 1: trafikskola – förskott med moms vid betalning, intäkt per körd lektion, återbetalning med momskredit och skuld till elever');

  // ================= Del 2: marina och båtplatser =================
  const MR = B + '/marina';
  const berth = async (code, kind, price) => {
    await go(MR); const f = owner.locator('form:has(button:has-text("Lägg till plats"))');
    await f.locator('input[name=code]').fill(code); await f.locator('select[name=kind]').selectOption(kind); await f.locator('input[name=price]').fill(price);
    await f.locator('button:has-text("Lägg till plats")').click(); await flash('Platsen är tillagd');
  };
  await berth('A1', 'summer', '10000'); await berth('V1', 'winter', '5000');
  const lease = async (season, code, tenant, deposit) => {
    await go(`${MR}?season=${season}`); const r = owner.locator(`tr.mr-berth[data-code="${code}"]`);
    await r.locator('input[name=tenant]').fill(tenant); if (deposit) await r.locator('input[name=deposit]').fill(deposit);
    await r.locator('button:has-text("Fakturera säsong")').click();
  };
  await lease(YEAR - 1, 'A1', 'Sen Seglare'); await flash('Säsongen är redan slut');
  await lease(YEAR, 'V1', 'Båtägare Berg', '500'); await flash('Säsongsfakturan 6 750,00 kr är bokförd – moms 1 250,00 kr');
  const V1 = () => owner.locator('tr.mr-berth[data-code="V1"]');
  const doneMonths = [10, 11, 12].filter((m) => iso(new Date(Date.UTC(YEAR, m, 0))) <= TODAY).length;
  if (doneMonths) {
    await go(`${MR}?season=${YEAR}`); await V1().locator('button:has-text("Intäktsför")').click();
    const ore = Math.round(500000 * doneMonths / 7); const fmt = (o) => String(Math.floor(o / 100)).replace(/\B(?=(\d{3})+$)/g, ' ') + ',' + String(o % 100).padStart(2, '0');
    await flash(`${fmt(ore)} kr är intäktsfört`);
  }
  await go(`${MR}?season=${YEAR}`); await V1().locator('button:text-is("Betald")').click(); await flash('Inbetalningen 6 750,00 kr är bokförd');
  await go(`${MR}?season=${YEAR}`); await V1().locator('button:has-text("Återbetala deposition")').click(); await flash('Depositionen 500,00 kr är återbetald');
  await go(`${MR}?season=${YEAR}`);
  assert(nb(await owner.locator('.mr-deposits').innerText()) === '0,00', 'marina: depositioner');
  await owner.fill('form:has(button:has-text("Ställ i kö")) input[name=name]', 'Kalle Kö'); await owner.click('button:has-text("Ställ i kö")'); await flash('Ställd i kö');
  await go(MR); await owner.locator('tr.mr-queue[data-name="Kalle Kö"] input[name=amount]').fill('250'); await owner.locator('tr.mr-queue[data-name="Kalle Kö"] button:has-text("Bokför köavgift")').click();
  await flash('Köavgiften är bokförd – moms 50,00 kr');
  log('Del 2: marina och båtplatser – säsongsfaktura med moms och deposition, periodisering per månad, inbetalning, återbetald deposition och köavgift');

  // ================= Del 3: apotek =================
  const PH = B + '/apotek';
  const bookPh = async () => {
    await go(PH); const f = owner.locator('form.ph-day');
    for (const [k, v] of Object.entries({ rx_patient: '1000', rx_region: '3000', otc: '500', goods: '250', rx_cost: '3000', otc_cost: '250', goods_cost: '100' })) await f.locator(`input[name=${k}]`).fill(v);
    await f.locator('button:has-text("Bokför dag")').click();
  };
  await bookPh(); await flash('Dagskassan är bokförd – moms 150,00 kr, fordran på regionen 3 000,00 kr');
  await bookPh(); await flash('Dagen är redan bokförd');
  await go(PH);
  assert((await owner.locator('tr.ph-group[data-key="rx"] .ph-pct').innerText()) === '25 %', 'apotek: marginal recept');
  await owner.fill('form.ph-settle input[name=amount]', '2900'); await owner.click('button:has-text("Bokför utbetalning")'); await flash('avviker');
  await go(PH);
  assert(nb(await owner.locator('.ph-receivable').innerText()) === '100,00', 'apotek: kvar att få från regionen');
  assert(await owner.locator('.ph-settled').count() === 1, 'apotek: avräknad');
  log('Del 3: apotek – receptbelagt utan moms, regionens del som fordran, marginal per varugrupp och avstämning av regionens utbetalning');

  // ================= Del 4: tolkförmedling =================
  const TK = B + '/tolk';
  const interp = async (name, kind, cost) => {
    await go(TK); const f = owner.locator('form:has(button:has-text("Lägg till tolk"))');
    await f.locator('input[name=name]').fill(name); await f.locator('input[name=languages]').fill('arabiska, persiska'); await f.locator('select[name=kind]').selectOption(kind); await f.locator('input[name=hourly_cost]').fill(cost);
    await f.locator('button:has-text("Lägg till tolk")').click();
  };
  await interp('Ali Tolk', 'freelance', '500'); await flash('OBS: kontrollera F-skatten');
  await interp('Eva Anställd', 'employee', '400'); await flash('Tolken är tillagd');
  await go(TK);
  { const f = owner.locator('form.tk-new'); await f.locator('select[name=interpreter_id]').selectOption({ label: 'Ali Tolk' });
    for (const [k, v] of Object.entries({ client: 'Region Syd', language: 'arabiska', job_on: day(1), hours: '2', waiting_hours: '1', rate: '800', travel: '150' })) await f.locator(`input[name=${k}]`).fill(v);
    await f.locator('button:has-text("Registrera uppdrag")').click(); }
  await flash('pris 2 150,00 kr, täckningsbidrag 750,00 kr. OBS: tolkens F-skatt är inte kontrollerad');
  await go(TK);
  assert((await owner.locator('tr.tk-job[data-client="Region Syd"]').getAttribute('data-overdue')) === '1', 'tolk: ofakturerat');
  await owner.locator('tr.tk-interp[data-name="Ali Tolk"] button:has-text("Markera kontrollerad")').click(); await flash('F-skatten är markerad som kontrollerad i dag');
  await go(TK);
  assert((await owner.locator('tr.tk-interp[data-name="Ali Tolk"]').getAttribute('data-ftax')) === '1', 'tolk: F-skatt');
  await owner.locator('tr.tk-job[data-client="Region Syd"] button:has-text("Fakturera")').click(); await flash('Uppdraget är fakturerat – 2 150,00 kr plus moms 537,50 kr');
  log('Del 4: tolkförmedling – arvode med tidsspillan och resa, täckningsbidrag, F-skattekontroll och fakturering');

  // ================= Del 5: auktionsfirma =================
  const AU = B + '/auktionsfirma';
  const lot = async (no, title, consignor, reserve, art) => {
    await go(AU); const f = owner.locator('form.au-new');
    await f.locator('input[name=lot]').fill(no); await f.locator('input[name=title]').fill(title); await f.locator('input[name=consignor]').fill(consignor); await f.locator('input[name=reserve]').fill(reserve);
    if (art) await f.locator('input[name=art]').check();
    await f.locator('button:has-text("Lämna in")').click(); await flash('Föremålet är inlämnat');
  };
  await lot('1', 'Byrå', 'Greta Gammal', '5000'); await lot('2', 'Oljemålning', 'Stig Samlare', '0', true); await lot('3', 'Vas', 'Greta Gammal', '1000');
  const hammer = async (no, price) => { await go(AU); const r = owner.locator(`tr.au-lot[data-lot="${no}"]`); await r.locator('input[name=hammer]').fill(price); await r.locator('button:has-text("Klubba")').click(); };
  await hammer('1', '4000'); await flash('Klubbat pris under utropspriset');
  await hammer('1', '10000'); await flash('köparen betalar 12 500,00 kr, moms 800,00 kr, till inlämnaren 8 500,00 kr');
  await hammer('2', '50000'); await flash('köparen betalar 62 500,00 kr, moms 4 000,00 kr, till inlämnaren 40 000,00 kr, följerätt 2 500,00 kr');
  await go(AU); await owner.locator('tr.au-lot[data-lot="3"] button:has-text("Återlämna")').click(); await flash('Föremålet är återlämnat till inlämnaren');
  await go(AU);
  assert(nb(await owner.locator('.au-debt').innerText()) === '48500,00', 'auktion: skuld till inlämnare');
  await owner.locator('tr.au-lot[data-lot="1"] button:has-text("Betala avräkning")').click(); await flash('Avräkningen 8 500,00 kr är utbetald till inlämnaren');
  await go(AU);
  assert(nb(await owner.locator('.au-debt').innerText()) === '40000,00', 'auktion: kvar efter avräkning');
  log('Del 5: auktionsfirma – köpar- och säljarprovision med moms, utropspris, följerätt för konst, återlämning och avräkning till inlämnaren');

  await browser.close(); mailServer.close(); viesServer.close();
  console.log('Omgång 58: alla steg gick igenom');
})().catch((e) => { console.error(e); process.exit(1); });
