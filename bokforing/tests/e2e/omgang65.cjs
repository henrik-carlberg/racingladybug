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

  const B = await newCompany('Bank 65 AB', '560865000');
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
  const click = async (url, sel) => { await go(url); await owner.locator(sel).first().click(); await owner.waitForURL(/ok=|error=/); };

  // ================= Del 1: konferens =================
  const CF = B + '/konferens';
  const conf = (vals) => send(CF, 'form.cf-new', vals, 'Spara bokning');
  await conf({ customer: 'Sen AB', arrival: day(-20), rooms: '10', release_on: day(5), package_gross: '2120', lodging_net: '1000', conf_net: '800' }); await flash('Konferensbokningen är sparad som nummer');
  await conf({ customer: 'Tidig AB', arrival: day(-30), rooms: '10', release_on: day(-10), package_gross: '2120', lodging_net: '1000', conf_net: '800' }); await flash('Konferensbokningen är sparad som nummer');
  await conf({ customer: 'Glömd AB', arrival: day(-20), rooms: '5', release_on: day(3), package_gross: '1000', conf_net: '800' }); await flash('Konferensbokningen är sparad som nummer');
  await conf({ customer: 'Fel AB', arrival: day(-5), rooms: '5', release_on: day(-10), package_gross: '1000', conf_net: '800' }); await flash('Släppdatumet ska vara före ankomsten');
  const cb = (c) => `.cf-b[data-customer="${c}"]`;
  await go(CF);
  assert(await owner.locator(`${cb('Sen AB')} .cf-overdue`).count() === 1 && await owner.locator(`${cb('Tidig AB')} .cf-overdue`).count() === 0, 'konferens: släppdatum passerat');
  await send(CF, `${cb('Sen AB')} form.cf-deposit`, { deposit: '2120' }, 'Handpenning betald'); await flash('Handpenningen är bokförd – moms 12 % 120,00 kr och 25 % 200,00 kr');
  await send(CF, `${cb('Sen AB')} form.cf-count`, { final_guests: '11' }, 'Spara antal'); await flash('Slutligt antal ska vara 1–10');
  await send(CF, `${cb('Sen AB')} form.cf-count`, { final_guests: '8' }, 'Spara antal'); await flash('avbokningsavgift 2 120,00 kr för rum som släpptes efter släppdatumet');
  await send(CF, `${cb('Tidig AB')} form.cf-count`, { final_guests: '9' }, 'Spara antal'); await flash('Slutligt antal är sparat');
  await go(CF); assert(!nb(await owner.locator(cb('Tidig AB')).innerText()).includes('avbokningsavgift'), 'konferens: ingen avgift före släppdatum');
  await send(CF, `${cb('Sen AB')} form.cf-invoice`, { food: '112', drinks: '125' }, 'Fakturera'); await flash('Konferensen är fakturerad – totalt 19 317,00 kr, att betala 17 197,00 kr efter handpenning');
  log('Del 1: konferens – paket fördelat på logi 12 % och konferens 25 %, handpenning med momsfördelning, avbokningsavgift efter släppdatum och slutfaktura');

  // ================= Del 2: skidanläggning =================
  const SK = B + '/skidanlaggning';
  await send(SK, 'form.sk-day', { day: TODAY, lift: '1060', rental: '250', school: '125' }, 'Bokför dagen'); await flash('Dagskassan är bokförd – moms 6 % 60,00 kr och 25 % 75,00 kr');
  await send(SK, 'form.sk-day', { day: TODAY, lift: '100' }, 'Bokför dagen'); await flash('Dagen är redan bokförd');
  await send(SK, 'form.sk-pass', { holder: 'Åkare 1', season: String(YEAR - 1), gross: '3180', sold_on: TODAY }, 'Sälj kort'); await flash('Säsongskortet är sålt – 3 000,00 kr exkl. moms');
  await click(SK, `tr.sk-season[data-season="${YEAR - 1}"] button:has-text("Intäktsför ${YEAR - 1}-12")`); await flash(`Säsongskort ${YEAR - 1}-12 är intäktsförda med 600,00 kr`);
  await go(SK); assert(await val(`tr.sk-season[data-season="${YEAR - 1}"] .sk-left`) === '2400,00', 'skid: kvar att intäktsföra');
  await send(SK, 'form.sk-snow', { day: TODAY, gross: '1250', hours: '8' }, 'Bokför'); await flash('Snötillverkningen är bokförd – 1 000,00 kr exkl. moms');
  log('Del 2: skidanläggning – dagskassa med liftkort 6 % och uthyrning/skidskola 25 %, säsongskort i förskott intäktsfört per månad, snötillverkning');

  // ================= Del 3: nöjespark =================
  const FN = B + '/noje';
  await send(FN, 'form.fn-day', { day: TODAY, admission: '1060', food: '1120', merch: '1250' }, 'Bokför dagen'); await flash('Dagskassan på 3 430,00 kr är bokförd');
  await send(FN, 'form.fn-party', { customer: 'Kalle 7 år', day: TODAY, kids: '10', price: '343', admission_net: '100', food_net: '100', bag_net: '100' }, 'Bokför kalas');
  await flash('Kalaset på 3 430,00 kr är bokfört – entré 1 060,00, mat 1 120,00, kalaspåse 1 250,00 kr');
  const sold = day(70);
  await send(FN, 'form.fn-card', { holder: 'Familjen Berg', gross: '1060', sold_on: sold }, 'Sälj årskort'); await flash('Årskortet är sålt – 1 000,00 kr exkl. moms intäktsförs över tolv månader');
  await go(FN); assert(await owner.locator('tr.fn-crow[data-holder="Familjen Berg"] .fn-behind').count() === 1, 'nöje: årskort efter');
  await send(FN, 'form.fn-recognize', { month: sold.slice(0, 7) }, 'Intäktsför månaden'); await flash('83,33 kr är intäktsfört för 1 årskort');
  await send(FN, 'form.fn-recognize', { month: sold.slice(0, 7) }, 'Intäktsför månaden'); await flash('Inga årskort att intäktsföra för månaden');
  await send(FN, 'form.fn-card', { holder: 'Sen köpare', gross: '1060', sold_on: sold }, 'Sälj årskort'); await flash('Årskort är redan intäktsförda för försäljningsmånaden');
  await go(FN); assert(await val('.fn-deferred') === '916,67', 'nöje: kvar att intäktsföra ' + await val('.fn-deferred'));
  log('Del 3: nöjespark – dagskassa med 6, 12 och 25 % moms, kalaspaket fördelat efter listpriser, årskort intäktsfört månadsvis med varning när det ligger efter');

  // ================= Del 4: media =================
  const MD = B + '/media';
  const ad = (vals) => send(MD, 'form.md-ad', vals, 'Fakturera annons');
  await ad({ advertiser: 'Annons AB', kind: 'se', net: '10000', day: TODAY }); await flash('Annonsen är fakturerad – 12 500,00 kr');
  await ad({ advertiser: 'Werbung GmbH', kind: 'eu', net: '10000', day: TODAY }); await flash('Omvänd skattskyldighet kräver köparens momsregistreringsnummer');
  await ad({ advertiser: 'Werbung GmbH', kind: 'eu', vat_no: 'DE123456789', net: '10000', day: TODAY }); await flash('Annonsen är fakturerad – 10 000,00 kr');
  await ad({ advertiser: 'US Corp', kind: 'world', net: '10000', day: TODAY }); await flash('Annonsen är fakturerad – 10 000,00 kr');
  await go(MD); assert(await val('tr.md-arow[data-advertiser="Werbung GmbH"] .md-vat') === '0,00' && await val('tr.md-arow[data-advertiser="Annons AB"] .md-vat') === '2500,00', 'media: moms per köpare');
  const ep = (vals) => send(MD, 'form.md-ep', vals, 'Fakturera sponsring');
  await ep({ title: 'Avsnitt 1', sponsor: 'Kaffe AB', kind: 'se', net: '5000', invoiced_on: day(40) }); await flash('Sponsringen är fakturerad – 6 250,00 kr');
  await ep({ title: 'Avsnitt 2', sponsor: 'Kaffe AB', kind: 'se', net: '5000', invoiced_on: TODAY }); await flash('Sponsringen är fakturerad – 6 250,00 kr');
  await click(MD, 'tr.md-erow[data-title="Avsnitt 2"] button:has-text("Publicerat")'); await flash('Avsnitt 2 är publicerat – 5 000,00 kr är intäktsfört');
  await go(MD);
  assert(await val('.md-deferred') === '5000,00' && await owner.locator('tr.md-erow[data-title="Avsnitt 1"] .md-late').count() === 1, 'media: förutbetald sponsring och varning');
  await send(MD, 'form.md-fl', { name: 'Ljud Lisa', orgnr: '5566778899' }, 'Lägg till frilansare'); await flash('F-skatt saknas, arvoden kan inte betalas som faktura');
  const fl = 'tr.md-frow[data-name="Ljud Lisa"]';
  await send(MD, `${fl} form.md-fee`, { description: 'Klippning', net: '2000' }, 'Betala arvode'); await flash('Ljud Lisa saknar godkänd F-skatt');
  await go(MD); await owner.locator(`${fl} form.md-ftax input[name=f_tax]`).check(); await submit(owner.locator(`${fl} form.md-ftax`), 'Kontrollerad idag'); await flash('F-skatten är kontrollerad');
  await send(MD, `${fl} form.md-fee`, { description: 'Klippning', net: '2000' }, 'Betala arvode'); await flash('Arvodet på 2 000,00 kr är bokfört');
  log('Del 4: media – annonser med 25 % moms, omvänd skattskyldighet inom EU och utan moms utanför EU, sponsring intäktsförd vid publicering, frilansare med F-skattespärr');

  // ================= Del 5: återvinning =================
  const RC = B + '/atervinning';
  await send(RC, 'form.rc-grade', { name: 'Koppar' }, 'Lägg till sort'); await flash('Sorten Koppar är tillagd');
  await send(RC, 'form.rc-grade', { name: 'Koppar' }, 'Lägg till sort'); await flash('Sorten finns redan');
  const buy = (vals) => send(RC, 'form.rc-buy', vals, 'Bokför vågsedel');
  await buy({ seller: 'Per', seller_kind: 'private', kg: '100', price_per_kg: '45', payment: 'cash', day: TODAY }); await flash('Skrot och metallavfall får inte betalas kontant');
  await buy({ seller: 'Per', seller_kind: 'private', kg: '100', price_per_kg: '45', payment: 'bank', day: TODAY }); await flash('Vågsedeln är bokförd – 4 500,00 kr. Säljarens identitet saknas');
  await buy({ seller: 'Bygg AB', seller_kind: 'company', kg: '200', price_per_kg: '40', payment: 'bank', day: TODAY }); await flash('Ange säljarens organisationsnummer');
  await buy({ seller: 'Bygg AB', seller_kind: 'company', id_number: '5566778899', kg: '200', price_per_kg: '40', payment: 'bank', day: TODAY }); await flash('Vågsedeln är bokförd – 8 000,00 kr, omvänd moms 2 000,00 kr');
  await buy({ seller: 'Anonym', seller_kind: 'private', kg: '10', price_per_kg: '45', payment: 'swish', day: TODAY }); await flash('Vågsedeln är bokförd – 450,00 kr');
  await send(RC, 'tr.rc-prow[data-seller="Per"] form.rc-id', { id_number: '8001011234' }, 'Spara'); await flash('Ange säljarens personnummer med tolv siffror');
  await send(RC, 'tr.rc-prow[data-seller="Per"] form.rc-id', { id_number: '198001011234' }, 'Spara'); await flash('Säljarens identitet är registrerad');
  await go(RC); assert(await owner.locator('tr.rc-prow[data-seller="Per"] .rc-noid').count() === 0 && await owner.locator('tr.rc-prow[data-seller="Anonym"] .rc-noid').count() === 1, 'återvinning: identitet');
  assert(!nb(await owner.locator('body').innerText()).includes('198001011234') && nb(await owner.locator('tr.rc-prow[data-seller="Per"]').innerText()).includes('19800101-XXXX'), 'återvinning: personnummer maskas');
  const sell = (vals) => send(RC, 'form.rc-sell', vals, 'Fakturera');
  await sell({ buyer: 'Stena', buyer_orgnr: '5560000000', kg: '400', net: '20000', day: TODAY }); await flash('Det finns bara 310 kg Koppar i lager');
  await sell({ buyer: 'Stena', buyer_orgnr: '5560000000', kg: '150', net: '9000', day: TODAY }); await flash('Försäljningen på 9 000,00 kr är fakturerad utan moms');
  await go(RC);
  assert(await val('tr.rc-g[data-grade="Koppar"] .rc-stock') === '160' && await val('tr.rc-g[data-grade="Koppar"] .rc-margin') === '2733,87', 'återvinning: lager och marginal ' + await val('tr.rc-g[data-grade="Koppar"] .rc-margin'));
  log('Del 5: återvinning – vågsedlar från privatpersoner och företag med omvänd moms, kontantförbud, identitetskrav, försäljning med omvänd moms, lager och marginal per sort');

  // Att göra-listan
  await go(B);
  const home = nb(await owner.locator('body').innerText());
  for (const s of ['Konferensblockförbisläppdatumetutanslutligtantal', 'Årskortsomliggerefteriintäktsföringen', 'Sponsradeavsnittsomintepubliceratsinom30dagar', 'Skrotinköpfrånprivatpersonerutanregistreradidentitet'])
    assert(home.includes(s), 'översikt: ' + s);

  await browser.close(); mailServer.close(); viesServer.close();
  console.log('Omgång 65: alla steg gick igenom');
})().catch((e) => { console.error(e); process.exit(1); });
