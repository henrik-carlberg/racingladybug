// E2E omgång 44: kontospecifikationer, betalningsprioritering, inventering av inventarier, prishöjning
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

  const newCompany = async (name, prefix) => {
    await owner.goto(BASE + '/');
    await owner.fill('input[name=name]', name);
    await owner.selectOption('select[name=company_type]', 'AB');
    await owner.fill('input[name=orgnr]', orgnrFor(String(prefix + (Date.now() % 900000)).slice(0, 9)));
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

  const addFy = async (B, y) => {
    await owner.goto(B + '/installningar');
    if (await owner.locator(`input[name=start][value="${y}-01-01"]`).count()) return;
    await owner.fill('form:has(button:has-text("Lägg till")) input[name=start]', `${y}-01-01`);
    await owner.fill('form:has(button:has-text("Lägg till")) input[name=end]', `${y}-12-31`);
    await owner.click('form:has(input[name=end]) button:has-text("Lägg till")');
    await owner.locator('text=Räkenskapsåret är tillagt').waitFor();
  };

  const num = (s) => Number(nb(s).replace(/[−–]/g, '-').replace(',', '.'));
  const pme = (() => { const d = new Date(); d.setDate(0); return d.toLocaleDateString('sv-SE'); })(); // föregående månads sista dag
  const pm = pme.slice(0, 7);

  // ── Del 2: kontospecifikationer ──
  const AS = await newCompany('Specifikation AB', '560420000');
  if (Number(pme.slice(0, 4)) < YEAR) await addFy(AS, YEAR - 1);
  await voucher(AS, 'Förutbetald försäkring', [[1790, 12000], [1930, -12000]], pme);
  await owner.goto(AS + `/rapporter/kontospecifikationer?period=${pm}`);
  const asRow = (a) => owner.locator(`tr.as-row[data-account="${a}"]`);
  if ((await asRow(1790).getAttribute('data-status')) !== 'missing') throw new Error('specifikation: saknas först');
  await asRow(1790).locator('form button').click(); await owner.locator('text=Kontot ska specificeras varje månad').waitFor();
  if ((await owner.locator('.as-open').innerText()).trim() !== '1') throw new Error('specifikation: en öppen');
  await owner.goto(AS + `/rapporter/kontospecifikationer?period=${pm}&konto=1790`);
  await owner.fill('input[name=d_0]', 'Företagsförsäkring'); await owner.fill('input[name=r_0]', 'Försäkringsbrev 2025'); await owner.fill('input[name=a_0]', '10000');
  await owner.click('button:has-text("Spara specifikationen")'); await owner.locator('text=Specifikationen är sparad').waitFor();
  await owner.click('button:has-text("Upprätta (signera)")'); await owner.waitForURL(/error=/);
  if (!(await text(owner)).includes('avviker från saldot med 2')) throw new Error('specifikation: differens stoppar');
  await owner.goto(AS + `/rapporter/kontospecifikationer?period=${pm}&konto=1790`);
  await owner.fill('input[name=d_1]', 'Hyresgaranti'); await owner.fill('input[name=a_1]', '2000');
  await owner.click('button:has-text("Spara specifikationen")'); await owner.locator('text=Specifikationen är sparad').waitFor();
  await owner.click('button:has-text("Upprätta (signera)")'); await owner.locator('text=Specifikationen är upprättad').waitFor();
  await owner.click('button:has-text("Granska (signera)")'); await owner.locator('text=Specifikationen är granskad').waitFor();
  if ((await asRow(1790).getAttribute('data-status')) !== 'reviewed' || (await owner.locator('.as-open').innerText()).trim() !== '0') throw new Error('specifikation: granskad');
  await voucher(AS, 'Mer förutbetalt', [[1790, 500], [1930, -500]], pme);
  await owner.goto(AS + `/rapporter/kontospecifikationer?period=${pm}`);
  if ((await asRow(1790).getAttribute('data-status')) !== 'changed') throw new Error('specifikation: ändrat saldo');
  log('Del 2: kontospecifikation med differens, upprättad och granskad, och ändrat saldo efter signering');

  // ── Del 3: betalningsprioritering vid kassabrist ──
  const PP = await newCompany('Kassabrist AB', '560430000');
  await voucher(PP, 'Insatt kapital', [[1930, 10000], [2081, -10000]], day(0));
  const si = async (sup, nr, total, due) => {
    await owner.goto(PP + '/leverantorsfakturor/ny');
    await owner.selectOption('select[name=supplier_id]', { label: sup });
    await owner.fill('input[name=invoice_number]', nr); await owner.fill('input[name=invoice_date]', day(0)); await owner.fill('input[name=due_date]', due);
    await owner.fill('input[name=total]', String(total)); await owner.locator('input[name=total]').blur(); await owner.fill('input[name=vat]', String(total / 5));
    await owner.fill('input[name=account_0]', '4010'); await owner.fill('input[name=amount_0]', String(total * 0.8));
    await owner.click('button:has-text("Registrera och bokför")'); await owner.waitForURL(/ok=/);
  };
  for (const n of ['Råvaror AB', 'Konsult AB']) { await owner.goto(PP + '/leverantorer'); await owner.fill('input[name=name]', n); await owner.click('button:has-text("Spara leverantör")'); await owner.waitForURL(/ok=/); }
  await si('Råvaror AB', 'R-1', 6000, day(-10));
  await si('Konsult AB', 'K-1', 5000, day(-5));
  await owner.goto(PP + '/leverantorsfakturor/prioritering');
  if (num(await owner.locator('.pp-gap').innerText()) !== -1000) throw new Error('prioritering: underskott ' + await owner.locator('.pp-gap').innerText());
  if ((await owner.locator('tr.pp-row').first().getAttribute('data-name')) !== 'Konsult AB') throw new Error('prioritering: tidigast förfallodag först');
  await owner.locator('table.pp-suppliers tr[data-name="Råvaror AB"] select[name=priority]').selectOption('critical');
  await owner.locator('table.pp-suppliers tr[data-name="Råvaror AB"] button').click(); await owner.locator('text=Prioriteten är sparad').waitFor();
  if ((await owner.locator('tr.pp-row').first().getAttribute('data-name')) !== 'Råvaror AB' || (await owner.locator('tr.pp-row[data-name="Konsult AB"]').getAttribute('data-pay')) !== '0') throw new Error('prioritering: kritisk leverantör först');
  const letter = owner.locator('section.pp-letter[data-supplier="Konsult AB"]');
  if (!(await letter.locator('textarea').inputValue()).includes('Vi vill be om anstånd med betalningen av faktura K-1')) throw new Error('prioritering: brev om anstånd');
  await letter.locator('input[name=proposed]').fill(day(-20)); await letter.locator('button').click(); await owner.locator('text=Anstånd är begärt för 1 fakturor').waitFor();
  await owner.locator('table.pp-deferrals button:has-text("Beviljat")').click(); await owner.locator('text=Förfallodagen är flyttad').waitFor();
  if ((await owner.locator('tr.pp-row[data-name="Konsult AB"] td').nth(3).innerText()).trim() !== day(-20)) throw new Error('prioritering: ny förfallodag');
  log('Del 3: betalningsprioritering med underskott, kritisk leverantör, brev om anstånd och flyttad förfallodag');

  // ── Del 4: inventering av inventarier ──
  const AC = await newCompany('Inventarier AB', '560440000');
  for (const [n, cost] of [['Skrivbord', '12000'], ['Projektor', '18000'], ['Laptop', '24000']]) {
    await owner.goto(AC + '/anlaggningar'); await owner.fill('input[name=name]', n); await owner.selectOption('select[name=category]', 'datorer');
    await owner.fill('input[name=acquired_on]', day(0)); await owner.fill('input[name=cost]', cost);
    await owner.click('button:has-text("Lägg upp tillgång")'); await owner.locator('text=upplagd i anläggningsregistret').waitFor();
  }
  await owner.goto(AC + '/anlaggningar/inventering');
  for (const [n, tag, loc] of [['Skrivbord', 'INV-1', 'Kontoret'], ['Projektor', 'INV-2', 'Konferensrummet'], ['Laptop', 'INV-3', 'Hemma hos Anna']]) {
    await owner.goto(AC + '/anlaggningar/inventering');
    const f = owner.locator(`table.ac-assets tr[data-name="${n}"] form`);
    await f.locator('input[name=tag]').fill(tag); await f.locator('input[name=location]').fill(loc); await f.locator('button').click(); await owner.locator('text=Uppgifterna är sparade').waitFor();
  }
  await owner.goto(AC + '/anlaggningar/inventering/etiketter');
  if ((await owner.locator('.ac-label').count()) !== 3 || !(await owner.locator('.ac-label[data-tag="INV-2"] svg').count())) throw new Error('inventering: QR-etiketter');
  await owner.goto(AC + '/anlaggningar/inventering');
  await owner.click('button:has-text("Påbörja inventering")'); await owner.locator('text=Inventeringen är påbörjad').waitFor();
  await owner.goto(AC + '/anlaggningar/inventering/skanna?tag=INV-1');
  await owner.click('button:has-text("Markera som funnen")'); await owner.locator('text=Skrivbord är markerad som funnen').waitFor();
  await owner.goto(AC + '/anlaggningar/inventering');
  await owner.locator('tr.ac-item[data-name="Projektor"] select[name=result]').selectOption('missing'); await owner.locator('tr.ac-item[data-name="Projektor"] input[name=note]').fill('Hittas inte');
  await owner.locator('tr.ac-item[data-name="Projektor"] button').click(); await owner.locator('text=Tillgången är kontrollerad').waitFor();
  await owner.click('button:has-text("Avsluta och skicka protokollet")'); await owner.waitForURL(/error=/);
  if (!(await text(owner)).includes('Alla tillgångar ska kontrolleras')) throw new Error('inventering: okontrollerad stoppar');
  await owner.goto(AC + '/anlaggningar/inventering');
  await owner.locator('tr.ac-item[data-name="Laptop"] button').click(); await owner.locator('text=Tillgången är kontrollerad').waitFor();
  if ((await owner.locator('.ac-unchecked').innerText()).trim() !== '0') throw new Error('inventering: alla kontrollerade');
  await owner.click('button:has-text("Avsluta och skicka protokollet")'); await owner.locator('text=Inventeringen är avslutad och protokollet skickat för signering').waitFor();
  await owner.click('button:has-text("Utrangera saknade tillgångar")'); await owner.locator('text=1 saknade tillgångar är utrangerade').waitFor();
  if (!(await owner.locator('tr.ac-item[data-name="Projektor"]').innerText()).includes('utrangerad')) throw new Error('inventering: utrangerad');
  await owner.locator('section.ac-count a:has-text("Protokollet")').click(); await owner.waitForURL(/dokument\/\d+/);
  const prot = await text(owner);
  if (!prot.includes('Inventeringsprotokoll') || !prot.includes('Saknas') || !prot.includes('Hittas inte')) throw new Error('inventering: protokoll ' + prot.slice(0, 500));
  log('Del 4: inventering med QR-etiketter, skanning, saknad tillgång, protokoll för signering och utrangering');

  // ── Del 5: prishöjning till kunder ──
  const PH = await newCompany('Prishöjning AB', '560450000');
  for (const m of ['Inköp, lager och logistik', 'Avtal och abonnemang']) {
    await owner.goto(PH + '/moduler'); await owner.locator(`.card:has(h2:text-is("${m}")) button:has-text("Aktivera")`).click(); await owner.waitForURL(/ok=/);
  }
  await owner.goto(PH + '/m/lager/artiklar');
  await owner.fill('input[name=sku]', 'P-1'); await owner.fill('input[name=name]', 'Kaffe'); await owner.fill('input[name=purchase_price]', '50'); await owner.fill('input[name=sales_price]', '100'); await owner.fill('input[name=opening_qty]', '10');
  await owner.click('button:has-text("Lägg upp artikel")'); await owner.locator('text=Artikeln är upplagd').waitFor();
  await owner.goto(PH + '/kunder'); await owner.fill('input[name=name]', 'Avtalskund AB'); await owner.click('button:has-text("Spara kund")'); await owner.waitForURL(/ok=/);
  await owner.goto(PH + '/m/avtal/nytt');
  await owner.selectOption('select[name=customer_id]', { label: 'Avtalskund AB' });
  await owner.fill('input[name=name]', 'Serviceavtal'); await owner.fill('input[name=start_date]', day(0));
  await owner.fill('input[name=d_0]', 'Service'); await owner.fill('input[name=p_0]', '1000');
  await owner.click('button:has-text("Skapa avtal")'); await owner.locator('text=Avtalet är skapat').waitFor();
  await owner.goto(PH + '/prishojning?pct=5');
  if (num(await owner.locator('table.ph-products tr[data-name="P-1 Kaffe"] .ph-next').innerText()) !== 105) throw new Error('prishöjning: nytt artikelpris');
  if (num(await owner.locator('.ph-contract-effect').innerText()) !== 600) throw new Error('prishöjning: effekt på avtal');
  await owner.fill('form:has(button:has-text("Planera prishöjningen")) input[name=pct]', '5');
  await owner.click('button:has-text("Planera prishöjningen")'); await owner.locator('text=Prishöjningen är planerad').waitFor();
  await owner.locator('tr.ph-plan[data-status="planned"] button:has-text("Genomför")').click(); await owner.locator('text=Prishöjningen är genomförd – 2 priser är ändrade').waitFor();
  await owner.goto(PH + '/prishojning?pct=5');
  if (num(await owner.locator('table.ph-products tr[data-name="P-1 Kaffe"] td').nth(1).innerText()) !== 105) throw new Error('prishöjning: artikelpriset höjt');
  if (num(await owner.locator('.ph-contract-effect').innerText()) !== 630) throw new Error('prishöjning: avtalet höjt');
  const notifyBtn = owner.locator('tr.ph-plan button:has-text("Avisera kunderna")');
  if (await notifyBtn.count()) { await notifyBtn.click(); await owner.locator('text=kunder är aviserade').waitFor(); }
  log('Del 5: prishöjning med nytt pris, effekt på avtal, genomförd på artiklar och avtal');

  //@@NEXT@@
  await browser.close(); mailServer.close(); viesServer.close();
  console.log('Omgång 44: alla steg gick igenom');
})().catch((e) => { console.error(e); process.exit(1); });
