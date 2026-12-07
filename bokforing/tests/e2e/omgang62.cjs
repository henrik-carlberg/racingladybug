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

  const B = await newCompany('Bank 62 AB', '560862000');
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

  // ================= Del 1: fotograf =================
  const PH = B + '/fotograf';
  const asg = async (vals) => { await go(PH); const f = owner.locator('form.ph-new'); await fill(f, vals); await submit(f, 'Boka uppdrag'); };
  await asg({ customer: 'Fel Felsson', title: 'Porträtt', shoot_on: TODAY, net: '1000', deposit: '2000' }); await flash('Handpenningen kan inte vara större än priset inklusive moms');
  await asg({ customer: 'Anna Berg', title: 'Bröllop Berg', shoot_on: day(10), net: '20000', deposit: '5000' }); await flash('Uppdraget är bokat – handpenningen är bokförd med moms 1 000,00 kr');
  await go(PH);
  assert(await val('.ph-deposits') === '5000,00', 'fotograf: handpenning');
  await owner.locator('tr.ph-asg[data-title="Bröllop Berg"] button:has-text("Leverera och fakturera")').click(); await flash('Uppdraget är levererat och fakturerat – 20 000,00 kr kvar att betala');
  const lic = async (vals, ad) => { await go(PH); const f = owner.locator('form.ph-licnew'); await fill(f, vals); if (ad) await f.locator('input[name=advertising]').check(); await submit(f, 'Fakturera licens'); };
  await lic({ customer: 'Reklambyrån', title: 'Höstkampanj', start_on: day(40), months: '12', net: '12000' }, true); await flash('Licensen är fakturerad – moms 3 000,00 kr');
  await lic({ customer: 'Förlaget', title: 'Omslagsbild', start_on: TODAY, months: '6', net: '6000' }, false); await flash('Licensen är fakturerad – moms 360,00 kr');
  await go(PH); await owner.locator('tr.ph-lic[data-title="Höstkampanj"] button:has-text("Intäktsför 1 000,00 kr")').click(); await flash('1 000,00 kr licensintäkt är intäktsförd');
  const sale = async (kind, vals) => { await go(PH); const f = owner.locator('form.ph-sale'); await f.locator('select[name=kind]').selectOption(kind); await fill(f, vals); await submit(f, 'Bokför försäljning'); };
  await sale('art', { day: TODAY, description: 'Signerad print 1/30', gross: '1120' }); await flash('Försäljningen är bokförd – moms 120,00 kr');
  await sale('rental', { day: TODAY, description: 'Objektiv 70–200', gross: '625' }); await flash('Försäljningen är bokförd – moms 125,00 kr');
  await go(PH);
  assert(await val('.ph-deposits') === '0,00', 'fotograf: handpenningen avräknad');
  assert(await val('tr.ph-lic[data-title="Höstkampanj"] .ph-left') === '11000,00' && await owner.locator('tr.ph-lic[data-title="Omslagsbild"] button').count() === 0, 'fotograf: licenser');
  log('Del 1: fotograf – uppdrag med handpenning, bildlicens 25 % för reklam och 6 % annars fördelad per månad, konstfotografi 12 % och uthyrning 25 %');

  // ================= Del 2: golfanläggning =================
  const GF = B + '/golf';
  const member = async (vals) => { await go(GF); const f = owner.locator('form.gf-new'); await fill(f, vals); await submit(f, 'Fakturera årsavgift'); };
  await member({ member: 'Greta Golf', year: String(YEAR), gross: '7420', invoiced_on: day(60) }); await flash('Årsavgiften är fakturerad – moms 420,00 kr');
  await member({ member: 'Sven Swing', year: String(YEAR), gross: '7420', invoiced_on: day(5) }); await flash('Årsavgiften är fakturerad – moms 420,00 kr');
  await member({ member: 'Greta Golf', year: String(YEAR), gross: '7420', invoiced_on: day(5) }); await flash('Medlemmen är redan fakturerad för året');
  await go(GF);
  const seasonRow = owner.locator(`tr.gf-season[data-year="${YEAR}"]`);
  if (TODAY.slice(5, 7) > '04') {
    await seasonRow.locator('button:has-text("Intäktsför april 2 000,00 kr")').click(); await flash('2 000,00 kr årsavgifter är intäktsförda');
    await go(GF); assert(await val(`tr.gf-season[data-year="${YEAR}"] .gf-left`) === '12000,00', 'golf: kvar efter april');
  }
  assert(await owner.locator('tr.gf-member[data-member="Greta Golf"] .bad').count() === 1 && await owner.locator('tr.gf-member[data-member="Sven Swing"] .bad').count() === 0, 'golf: sen betalning');
  await owner.locator('tr.gf-member[data-member="Greta Golf"] button:text-is("Betald")').click(); await flash('Årsavgiften 7 420,00 kr är betald');
  { await go(GF); const f = owner.locator('form.gf-day'); await fill(f, { day: TODAY, greenfee: '1060', range: '53', shop: '250', carts: '125' }); await submit(f, 'Bokför dagen'); }
  await flash('Dagskassan är bokförd – moms 138,00 kr');
  log('Del 2: golfanläggning – årsavgifter 6 % fördelade över säsongen, sen betalning, dagskassa med greenfee och range 6 % och shop och golfbilar 25 %');

  // ================= Del 3: åkeri =================
  const HL = B + '/akeri';
  const truck = async (vals) => { await go(HL); const f = owner.locator('form.hl-trucknew'); await fill(f, vals); await submit(f, 'Lägg till lastbil'); };
  await truck({ reg_no: 'trk 001', name: 'Scania 1' }); await flash('Lastbilen är tillagd');
  await truck({ reg_no: 'TRK002', name: 'Volvo 2' }); await flash('Lastbilen är tillagd');
  await truck({ reg_no: 'TRK-001' }); await flash('Lastbilen finns redan');
  const job = async (vals) => { await go(HL); const f = owner.locator('form.hl-job'); await f.locator('select[name=truck_id]').selectOption({ label: 'TRK001 – Scania 1' }); await fill(f, vals); await submit(f, 'Registrera körning'); };
  await job({ customer: 'Byggvaror AB', driven_on: `${prev}-04`, route: 'Göteborg–Borås', freight: '10000', surcharge_pct: '12,5', tolls: '150' }); await flash('Körningen är registrerad');
  await job({ customer: 'Byggvaror AB', driven_on: `${prev}-18`, route: 'Borås–Jönköping', freight: '5000', surcharge_pct: '12,5' }); await flash('Körningen är registrerad');
  { await go(HL); const r = owner.locator('.hl-toinvoice[data-customer="Byggvaror AB"]'); assert(nb(await r.innerText()).includes('17025,00'), 'åkeri: att fakturera'); await r.locator(`button:has-text("Fakturera ${prev}")`).click(); }
  await flash('Fraktfakturan är bokförd – 21 281,25 kr inkl. moms');
  await job({ customer: 'Byggvaror AB', driven_on: `${prev}-20`, route: 'Sen körning', freight: '1000' }); await flash('Kunden är redan fakturerad för den månaden');
  { await go(HL); const f = owner.locator('form.hl-cost'); await f.locator('select[name=truck_id]').selectOption({ label: 'TRK001 – Scania 1' }); await f.locator('select[name=kind]').selectOption('fuel'); await fill(f, { day: TODAY, gross: '2500' }); await submit(f, 'Bokför kostnad'); }
  await flash('Kostnaden är bokförd – ingående moms 500,00 kr');
  await go(HL);
  assert(await val('tr.hl-truck[data-reg="TRK001"] .hl-result') === (prev.slice(0, 4) === TODAY.slice(0, 4) ? '14875,00' : '−2000,00'), 'åkeri: resultat per bil ' + await val('tr.hl-truck[data-reg="TRK001"] .hl-result'));
  { const r = owner.locator('tr.hl-jobrow[data-route="Göteborg–Borås"]'); await r.locator('summary').click(); const f = r.locator('form.hl-damage'); await fill(f, { description: 'Krossat glas', reserve: '5000' }); await submit(f, 'Anmäl skada'); }
  await flash('Godsskadan är anmäld och avsatt');
  await go(HL);
  assert(await val('.hl-provision') === '5000,00', 'åkeri: avsättning');
  { const r = owner.locator('tr.hl-dmg[data-desc="Krossat glas"]'); await r.locator('input[name=paid]').fill('6500'); await submit(r, 'Reglera'); }
  await flash('Skadan är reglerad – 1 500,00 kr mer än avsatt');
  await go(HL);
  assert(await val('.hl-provision') === '0,00', 'åkeri: avsättningen upplöst');
  log('Del 3: åkeri – lastbilar, körningar med bränsletillägg och vägavgifter som månadsfaktura per kund, kostnader och resultat per bil, godsskada med avsättning och reglering');

  // ================= Del 4: fastighetsmäklare =================
  const RM = B + '/maklare';
  const listing = async (vals) => { await go(RM); const f = owner.locator('form.rm-new'); await fill(f, vals); await submit(f, 'Registrera uppdrag'); };
  await listing({ seller: 'Fel Felsson', address: 'Felgatan 1', commission_pct: '2', commission_fixed: '50000' }); await flash('Ange antingen provision i procent eller ett fast arvode');
  await listing({ seller: 'Säljare Sund', address: 'Storgatan 1', commission_pct: '2,5', ads: '10000' }); await flash('Uppdraget är registrerat');
  await listing({ seller: 'Lisa Lägenhet', address: 'Parkvägen 7', commission_fixed: '60000' }); await flash('Uppdraget är registrerat');
  const lst = (a) => owner.locator(`section.rm-listing[data-address="${a}"]`);
  const sell = async (a, vals) => { await go(RM); const f = lst(a).locator('form.rm-sell'); await fill(f, vals); await submit(f, 'Kontrakt skrivet'); };
  await sell('Storgatan 1', { price: '4000000', deposit: '400000', sold_on: day(30), access_on: day(1) }); await flash('Objektet är sålt – provision 100 000,00 kr exkl. moms vid tillträdet');
  await go(RM);
  assert(await val('.rm-client') === '400000,00', 'mäklare: klientmedel');
  assert(await lst('Storgatan 1').locator('text=Tillträdet har passerat').count() === 1, 'mäklare: passerat tillträde');
  { const f = lst('Storgatan 1').locator('form.rm-close'); await f.locator('input[name=set_off]').check(); await submit(f, 'Tillträde – fakturera provision'); }
  await flash('Provisionen är fakturerad – 137 500,00 kr inkl. moms, 137 500,00 kr kvittat mot handpenningen; 262 500,00 kr betalas ut till säljaren');
  await sell('Parkvägen 7', { price: '2500000', deposit: '250000', sold_on: TODAY, access_on: day(-30) }); await flash('Objektet är sålt – provision 60 000,00 kr exkl. moms vid tillträdet');
  await go(RM);
  assert(await lst('Parkvägen 7').locator('form.rm-close').count() === 0, 'mäklare: tillträdet har inte kommit');
  await lst('Parkvägen 7').locator('button:has-text("Köpet går åter")').click(); await flash('Uppdraget är avbrutet – handpenningen 250 000,00 kr betalas tillbaka till köparen');
  await go(RM);
  assert(await val('.rm-client') === '0,00', 'mäklare: klientmedel tomt');
  log('Del 4: fastighetsmäklare – provision i procent eller fast, handpenning som klientmedel, provisionsfaktura vid tillträde kvittad mot handpenningen och köp som går åter');

  // ================= Del 5: tryckeri =================
  const PR = B + '/tryckeri';
  const quote = async (kind, vals) => { await go(PR); const f = owner.locator('form.pr-new'); await f.locator('select[name=kind]').selectOption(kind); await fill(f, vals); await submit(f, 'Registrera offert'); };
  await quote('books', { customer: 'Förlaget Ord', title: 'Diktsamling 300 ex', quote: '30000', quoted_on: day(14) }); await flash('Offerten är registrerad');
  await quote('print', { customer: 'Café Bönan', title: 'Menyer', quote: '2000', quoted_on: day(3) }); await flash('Offerten är registrerad');
  const job2 = (title) => owner.locator(`tr.pr-job[data-title="${title}"]`);
  const step = async (title, label, vals = {}) => { await go(PR); const r = job2(title); await fill(r, vals); await submit(r, label); };
  await step('Diktsamling 300 ex', 'Orderbekräfta'); await flash('Jobbet är orderbekräftat');
  await step('Diktsamling 300 ex', 'Tryckt', { paper_cost: '4500', spoilage: '500' }); await flash('Jobbet är tryckt – makulatur 10 %');
  await go(PR);
  assert(await val('.pr-wip') === '4500,00', 'tryckeri: pågående arbete');
  await step('Diktsamling 300 ex', 'Leverera och fakturera'); await flash('Jobbet är levererat och fakturerat – 31 800,00 kr inkl. moms');
  await step('Menyer', 'Orderbekräfta'); await flash('Jobbet är orderbekräftat');
  await step('Menyer', 'Tryckt', { paper_cost: '300', spoilage: '100' }); await flash('Jobbet är tryckt – makulatur 25 %');
  await go(PR);
  assert(await job2('Menyer').locator('.pr-spoilwarn').count() === 1, 'tryckeri: makulaturvarning');
  await step('Menyer', 'Leverera och fakturera'); await flash('Jobbet är levererat och fakturerat – 2 500,00 kr inkl. moms');
  await go(PR);
  assert(await val('.pr-wip') === '0,00', 'tryckeri: pågående arbete kostnadsfört');
  log('Del 5: tryckeri – offert, orderbekräftelse, papper till pågående arbete och makulatur med varning, leverans med 6 % för böcker och 25 % för trycksaker');

  await browser.close(); mailServer.close(); viesServer.close();
  console.log('Omgång 62: alla steg gick igenom');
})().catch((e) => { console.error(e); process.exit(1); });
