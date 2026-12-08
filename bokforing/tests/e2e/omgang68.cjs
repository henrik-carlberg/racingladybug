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

  const B = await newCompany('Bank 68 AB', '560868000');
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
  const send = async (url, sel, vals, label, boxes = []) => { await go(url); const f = owner.locator(sel).first(); await put(f, vals); for (const b of boxes) await f.locator(`[name=${b}]`).check(); await submit(f, label); };
  const click = async (url, sel) => { await go(url); await owner.locator(sel).first().click(); await owner.waitForURL(/ok=|error=/); };

  // ================= Del 1: kafferosteri =================
  const CR = B + '/kafferosteri';
  const lot = (vals) => send(CR, 'form.cr-lot', { day: TODAY, ...vals }, 'Bokför inköp');
  await lot({ supplier: 'Bönhandel GmbH', kind: 'eu', origin: 'Etiopien', kg: '60', net: '6000', day: day(40) }); await flash('Råkaffet är bokfört – moms 720,00 kr');
  await lot({ supplier: 'Svenska Bönor', kind: 'se', origin: 'Brasilien', kg: '40', net: '4400' }); await flash('Råkaffet är bokfört – moms 528,00 kr');
  const roast = (vals) => send(CR, 'form.cr-roast', { day: TODAY, ...vals }, 'Registrera rostning');
  await roast({ green_kg: '120', roasted_kg: '100' }); await flash('Det finns bara 100 kg råkaffe i lager');
  await roast({ green_kg: '10', roasted_kg: '12' }); await flash('Det rostade kaffet kan inte väga mer än råkaffet');
  await roast({ green_kg: '50', roasted_kg: '42', profile: 'Mellan' }); await flash('Rostningen är registrerad – svinn 16 %');
  const csale = (vals) => send(CR, 'form.cr-sale', { day: TODAY, ...vals }, 'Fakturera');
  await csale({ buyer: 'Café Ek', kg: '50', net: '15000' }); await flash('Det finns bara 42 kg rostat kaffe i lager');
  await csale({ buyer: 'Café Ek', kg: '30', net: '9000' }); await flash('Försäljningen är fakturerad – 10 080,00 kr');
  await go(CR); assert(await owner.locator('.cr-low').count() === 0, 'kaffe: räcker 30 dagar');
  await roast({ green_kg: '40', roasted_kg: '34', profile: 'Mörk' }); await flash('svinn 15 %');
  await go(CR);
  assert(await val('.cr-green') === '10kg' && await val('.cr-roasted') === '46kg' && await owner.locator('.cr-low').count() === 1, 'kaffe: lager ' + await val('.cr-green') + ' ' + await val('.cr-roasted'));
  assert(await val('.cr-cost') === '123,16kr', 'kaffe: kostnad per kilo ' + await val('.cr-cost'));
  log('Del 1: kafferosteri – råkaffe som EU-förvärv och från Sverige med 12 % moms, rostning med svinn och lagerkontroll, försäljning, kostnad per rostat kilo och varning när lagret tar slut');

  // ================= Del 2: gravskötsel =================
  const GC = B + '/gravskotsel';
  const contract = (vals) => send(GC, 'form.gc-new', vals, 'Spara avtal');
  await contract({ holder: 'Anna', grave: 'Kv A 12', years: '30', starts_on: day(740), gross: '3000' }); await flash('Avtalet kan gälla 1–25 år');
  await contract({ holder: 'Anna', grave: 'Kv A 12', years: '3', starts_on: day(740), gross: '3000' }); await flash('Avtalet är sparat');
  await contract({ holder: 'Bertil', grave: 'Kv B 3', years: '1', starts_on: day(330), gross: '1000' }); await flash('Avtalet är sparat');
  await go(GC); assert(await owner.locator('form.gc-recognize button').isDisabled(), 'grav: inget att intäktsföra före betalning');
  const gc = (g) => `tr.gc-row[data-grave="${g}"]`;
  assert(await owner.locator(`${gc('Kv B 3')} .gc-ending`).count() === 1 && await owner.locator(`${gc('Kv A 12')} .gc-ending`).count() === 0, 'grav: förnyas');
  await send(GC, `${gc('Kv A 12')} form.gc-pay`, {}, 'Betald'); await flash('Betalningen på 3 000,00 kr är bokförd som förutbetald intäkt');
  await go(GC); assert(await val('.gc-due') === '24avtalsmånaderattintäktsföra', 'grav: att intäktsföra ' + await val('.gc-due'));
  await click(GC, 'form.gc-recognize button'); await flash('24 avtalsmånader är intäktsförda – 1 600,00 kr');
  await go(GC); assert(await val(`${gc('Kv A 12')} .gc-prepaid`) === '800,00' && await val(`${gc('Kv A 12')} .gc-done`) === '24av36mån', 'grav: kvar');
  assert(await owner.locator('form.gc-recognize button').isDisabled(), 'grav: inget mer att intäktsföra');
  await send(GC, 'form.gc-plant', { customer: 'Anna', season: 'Vårplantering', contract_id: 'Kv A 12', gross: '625', day: TODAY }, 'Fakturera'); await flash('Planteringen är fakturerad');
  log('Del 2: gravskötsel – förskottsbetalt avtal som förutbetald intäkt, linjär intäktsföring per gången avtalsmånad, avtal som ska förnyas och säsongsplantering');

  // ================= Del 3: gårdsmejeri =================
  const FD = B + '/gardsmejeri';
  await send(FD, 'form.fd-milk', { supplier: 'Gården', litres: '500', net: '2000', day: TODAY }, 'Bokför inköp'); await flash('Mjölkinköpet är bokfört – moms 240,00 kr');
  const batch = (vals) => send(FD, 'form.fd-batch', vals, 'Lägg i lager');
  await batch({ cheese: 'Brie', made_on: day(70), ripen_days: '60', kg: '30', cost: '3000' }); await flash('Batchen ligger i lager – färdiglagrad');
  await batch({ cheese: 'Lagrad', made_on: day(10), ripen_days: '365', kg: '20', cost: '2000' }); await flash('Batchen ligger i lager');
  await batch({ cheese: 'Dålig', made_on: day(90), ripen_days: '30', kg: '10', cost: '1500' }); await flash('Batchen ligger i lager');
  await batch({ cheese: 'Väntar', made_on: day(50), ripen_days: '20', kg: '5', cost: '500' }); await flash('Batchen ligger i lager');
  const fd = (c) => `tr.fd-row[data-cheese="${c}"]`;
  await go(FD); assert(await owner.locator(`${fd('Brie')} .fd-ripe`).count() === 1 && await owner.locator(`${fd('Lagrad')} .fd-ripe`).count() === 0, 'mejeri: mogna');
  await send(FD, `${fd('Lagrad')} form.fd-decide`, { decision: 'approve' }, 'Spara'); await flash('Osten är inte färdiglagrad förrän');
  await send(FD, `${fd('Brie')} form.fd-decide`, { decision: 'approve' }, 'Spara'); await flash('Batchen är godkänd för försäljning');
  await send(FD, `${fd('Dålig')} form.fd-decide`, { decision: 'reject' }, 'Spara'); await flash('Batchen är kasserad – 1 500,00 kr nedskrivet');
  await send(FD, `${fd('Brie')} form.fd-sale`, { buyer: 'Saluhallen', kg: '40', net: '8000' }, 'Sälj'); await flash('Det finns bara 30 kg kvar av batchen');
  await send(FD, `${fd('Brie')} form.fd-sale`, { buyer: 'Saluhallen', kg: '10', net: '2000' }, 'Sälj'); await flash('Försäljningen är fakturerad – 2 240,00 kr');
  await go(FD);
  assert(await val(`${fd('Brie')} .fd-left`) === '20kg' && await val(`${fd('Brie')} .fd-value`) === '2000,00' && await val(`${fd('Dålig')} .fd-value`) === '0,00', 'mejeri: lagervärde ' + await val(`${fd('Brie')} .fd-value`));
  assert(await owner.locator(`${fd('Dålig')} form`).count() === 0 && await owner.locator(`${fd('Lagrad')} form.fd-sale`).count() === 0, 'mejeri: bara godkända säljs');
  log('Del 3: gårdsmejeri – mjölk med 12 % moms, ostbatcher i lager, kvalitetskontroll först när osten är färdiglagrad, försäljning med lagervärde och nedskrivning av kasserad batch');

  // ================= Del 4: bevakning =================
  const SG = B + '/bevakning';
  const guard = (name, exp) => send(SG, 'form.sg-guard', { name, expires_on: exp }, 'Spara väktare');
  await guard('Kalle', day(-200)); await flash('Väktaren är sparad');
  await guard('Utgången', day(5)); await flash('Väktaren är sparad');
  await guard('Snart', day(-10)); await flash('Väktaren är sparad');
  const sgr = (n) => `tr.sg-guard-row[data-name="${n}"]`;
  await go(SG); assert(await owner.locator(`${sgr('Utgången')} .sg-expired`).count() === 1 && await owner.locator(`${sgr('Snart')} .sg-expiring`).count() === 1 && await owner.locator(`${sgr('Kalle')} .bad`).count() === 0, 'bevakning: godkännanden');
  const assign = (vals) => send(SG, 'form.sg-assign', { day: TODAY, ...vals }, 'Fakturera');
  await assign({ guard_id: 'Utgången', customer: 'Lager AB', kind: 'guarding', hours: '8', rate: '500' }); await flash('Utgångens godkännande gick ut');
  await assign({ guard_id: 'Kalle', customer: 'Lager AB', kind: 'guarding', hours: '8', ob_hours: '9', rate: '500' }); await flash('OB-timmarna kan inte vara fler än timmarna');
  await assign({ guard_id: 'Kalle', customer: 'Lager AB', kind: 'guarding', hours: '8', ob_hours: '4', rate: '500', ob_pct: '50' }); await flash('Uppdraget är fakturerat – 6 250,00 kr');
  await assign({ guard_id: 'Kalle', customer: 'Butik', kind: 'callout', fee: '1200' }); await flash('Uppdraget är fakturerat – 1 500,00 kr');
  await send(SG, 'form.sg-sub', { customer: 'Brf Ek', site: 'Garage', monthly: '400' }, 'Spara abonnemang'); await flash('Abonnemanget är sparat');
  await send(SG, 'form.sg-month', { month: `${YEAR - 1}-06` }, 'Fakturera månaden'); await flash('Inga aktiva abonnemang har startat den månaden');
  await send(SG, 'form.sg-sub', { customer: 'Butik', site: 'Lager', monthly: '600' }, 'Spara abonnemang'); await flash('Abonnemanget är sparat');
  await send(SG, 'form.sg-month', {}, 'Fakturera månaden'); await flash('2 abonnemang är fakturerade – 1 250,00 kr');
  await send(SG, 'form.sg-month', {}, 'Fakturera månaden'); await flash('Alla aktiva abonnemang är redan fakturerade för månaden');
  await go(SG); assert(await val('.sg-last') === MONTHSTR, 'bevakning: senast fakturerad ' + await val('.sg-last'));
  log('Del 4: bevakning – väktare med godkännande som spärrar uppdrag när det gått ut, bevakning med OB-tillägg, larmutryckning och larmövervakning en gång per månad');

  // ================= Del 5: bärgning =================
  const TW = B + '/bargning';
  const tow = (vals, boxes = []) => send(TW, 'form.tw-new', { day: TODAY, ...vals }, 'Fakturera', boxes);
  await tow({ regno: 'ABC 123', owner: 'Olle', km: '40', km_rate: '25', excess: '1500', hours: '1,5', hour_rate: '800' }); await flash('Ange försäkrings- eller assistansbolaget');
  await tow({ regno: 'ABC 123', owner: 'Olle', km: '40', km_rate: '25', hours: '1,5', hour_rate: '800', insurer: 'Assistancekåren', excess: '1500' }); await flash('Bärgningen är fakturerad – 2 750,00 kr, ägaren betalar 1 500,00 kr, bolaget 1 250,00 kr');
  await tow({ regno: 'XYZ 999', owner: 'Stina', km: '10', km_rate: '30' }, ['stored']); await flash('Ange dygnspriset för uppställning');
  await tow({ regno: 'XYZ 999', owner: 'Stina', km: '10', km_rate: '30', storage_rate: '150', day: day(40) }, ['stored']); await flash('Bärgningen är fakturerad – 375,00 kr, ägaren betalar 375,00 kr');
  await tow({ regno: 'DEF-456', owner: 'Per', km: '5', km_rate: '20', storage_rate: '100', day: day(3) }, ['stored']); await flash('Bärgningen är fakturerad – 125,00 kr');
  const tw = (r) => `tr.tw-row[data-regno="${r}"]`;
  await go(TW);
  assert(await val(`${tw('XYZ999')} .tw-days`) === '40dygn(6000,00kr)' && await owner.locator(`${tw('XYZ999')} .tw-long`).count() === 1 && await owner.locator(`${tw('DEF456')} .tw-long`).count() === 0, 'bärgning: uppställning ' + await val(`${tw('XYZ999')} .tw-days`));
  await send(TW, `${tw('DEF456')} form.tw-release`, {}, 'Uthämtad'); await flash('Fordonet är uthämtat – 3 dygn, 300,00 kr');
  await send(TW, `${tw('ABC123')} form.tw-paid`, {}, 'Bolaget betalt'); await flash('Bolagets betalning på 1 250,00 kr är bokförd');
  await go(TW); assert(await owner.locator(`${tw('ABC123')} form.tw-paid`).count() === 0 && await owner.locator(`${tw('DEF456')} form.tw-release`).count() === 0, 'bärgning: betald och uthämtad');
  log('Del 5: bärgning – km och timmar med 25 % moms, självrisk hos ägaren och fordran på assistansbolaget, uppställning per dygn och fordon som stått länge');

  // Att göra-listan
  await go(B);
  const home = nb(await owner.locator('body').innerText());
  for (const s of ['Råkaffelagreträckermindreäntvåveckor', 'Gravskötselavtalsomlöperutinom60dagar', 'Färdiglagradeostbatchersomväntarpåkvalitetskontroll', 'Väktarevarsgodkännandegårutinom30dagarellerhargåttut', 'Fordonsomståttuppställdamerän30dygn'])
    assert(home.includes(s), 'översikt: ' + s);

  await browser.close(); mailServer.close(); viesServer.close();
  console.log('Omgång 68: alla steg gick igenom');
})().catch((e) => { console.error(e); process.exit(1); });
