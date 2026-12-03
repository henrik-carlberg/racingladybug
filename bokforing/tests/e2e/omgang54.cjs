// E2E omgång 54: mervärdesskattegrupp, investeraravdrag, insamlingar och lotterier, VMB för resetjänster, taxi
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

  const B = await newCompany('Bank 54 AB', '560854000');
  const MM = String(new Date().getMonth() + 1).padStart(2, '0');
  const TODAY = day(0), MONTHSTR = TODAY.slice(0, 7);

  // ================= Del 1: mervärdesskattegrupp =================
  const VG = B + '/moms/grupp';
  await go(VG);
  await owner.fill('input[name=group_vat_no]', 'SE560854000101'); await owner.check('input[name=head_fi_supervised]');
  await owner.click('button:has-text("Spara gruppen")'); await flash('Gruppen är sparad');
  const member = async (name, orgnr, fi, se) => {
    await go(VG);
    const f = owner.locator('form:has(button:has-text("Lägg till medlem"))');
    await f.locator('input[name=name]').fill(name); await f.locator('input[name=orgnr]').fill(orgnr); await f.locator('input[name=joined_on]').fill(`${YEAR}-01-01`);
    if (!fi) await f.locator('input[name=fi_supervised]').uncheck();
    if (!se) await f.locator('input[name=se_establishment]').uncheck();
    await f.locator('button:has-text("Lägg till medlem")').click();
  };
  const fondOrg = orgnrFor('559054000');
  await member('Fond 54 AB', fondOrg, true, true); await flash('anmäl ändringen till Skatteverket');
  await member('Utland 54 Ltd', orgnrFor('559054100'), false, false); await flash('OBS');
  await go(VG);
  assert((await owner.locator('tr.vg-member[data-name="Utland 54 Ltd"]').getAttribute('data-issues')) === 'not_fi,no_se', 'momsgrupp: villkor');
  await go(B + '/kunder'); await owner.fill('input[name=name]', 'Fond 54 AB'); await owner.fill('input[name=orgnr]', fondOrg); await owner.click('button:has-text("Spara kund")'); await owner.waitForURL(/ok=/);
  await invoice(B, 'Fond 54 AB', 1000, TODAY);
  await go(VG);
  assert((await owner.locator('.vg-flag').innerText()).includes('till Fond 54 AB'), 'momsgrupp: faktura med moms inom gruppen ' + (await text(owner)).slice(0, 800));
  await post(owner.locator('tr.vg-member[data-name="Fond 54 AB"] button.vg-report')); await go(VG);
  assert((await owner.locator('tr.vg-member[data-name="Fond 54 AB"] button.vg-report').count()) === 0, 'momsgrupp: anmäld');
  const ret = owner.locator('tr.vg-return[data-name="Fond 54 AB"]');
  await ret.locator('input[name=output_vat]').fill('1000'); await ret.locator('input[name=input_vat]').fill('200');
  await post(ret.locator('button:has-text("Spara")')); await go(VG + `?period=${MONTHSTR}`);
  assert(num(await owner.locator('.vg-output').innerText()) === 1250 && num(await owner.locator('.vg-topay').innerText()) === 1050, 'momsgrupp: deklaration ' + (await text(owner)).slice(-600));
  assert((await owner.locator('.vg-missing').innerText()).startsWith('1 '), 'momsgrupp: saknas');
  await owner.locator('tr.vg-member[data-name="Utland 54 Ltd"] button:has-text("Utträde")').click(); await flash('Utträdet är registrerat');
  log('Del 1: mervärdesskattegrupp – villkor för medlemmar, moms på faktura inom gruppen, anmälan av ändringar och samlad deklaration');

  // ================= Del 2: investeraravdrag =================
  const ID = B + '/aktiebok/investeraravdrag';
  const issue = async (name, payroll) => {
    await go(ID);
    const f = owner.locator('form:has(button:has-text("Registrera emission"))');
    await f.locator('input[name=name]').fill(name); await f.locator('input[name=avg_employees]').fill('12');
    await f.locator('input[name=turnover]').fill('5000000'); await f.locator('input[name=balance_total]').fill('3000000'); await f.locator('input[name=payroll_base]').fill(payroll);
    await post(f.locator('button:has-text("Registrera emission")'));
  };
  await issue('Nyemission A', '600000');
  await issue('Nyemission B', '100000');
  const sub = async (iss, investor, pn, paid, votes) => {
    await go(ID);
    const f = owner.locator(`.id-issue[data-name="${iss}"] form:has(button:has-text("Lägg till förvärv"))`);
    await f.locator('input[name=investor]').fill(investor); await f.locator('input[name=pnr]').fill(pn.replace('-', ''));
    await f.locator('input[name=shares]').fill('1000'); await f.locator('input[name=paid]').fill(paid); await f.locator('input[name=paid_on]').fill(TODAY); await f.locator('input[name=votes_pct]').fill(votes);
    await f.locator('button:has-text("Lägg till förvärv")').click();
  };
  const ivar = pnr('19700101', false, 41);
  await sub('Nyemission A', 'Ivar Investerare', ivar, '200000', '10'); await flash('Förvärvet är registrerat');
  await sub('Nyemission A', 'Ivar Investerare', ivar, '1200000', '10'); await flash('Förvärvet är registrerat');
  await sub('Nyemission A', 'Stina Storägare', pnr('19750505', true, 42), '1600000', '45'); await flash('mer än 40 %');
  await go(ID);
  const ia = owner.locator('.id-issue[data-name="Nyemission A"]');
  assert((await ia.getAttribute('data-qualifies')) === 'true' && num(await ia.locator('.id-deduction').innerText()) === 650000, 'investeraravdrag: tak 650 000 ' + (await ia.innerText()).slice(0, 600));
  assert((await owner.locator('.id-issue[data-name="Nyemission B"]').getAttribute('data-qualifies')) === 'false' && (await owner.locator('.id-issue[data-name="Nyemission B"] [data-check=payroll]').innerText()).startsWith('✗'), 'investeraravdrag: löneunderlag');
  await ia.locator('tr.id-sub').first().locator('summary').click();
  await ia.locator('tr.id-sub').first().locator('input[name=disposed_on]').fill(TODAY);
  await post(ia.locator('tr.id-sub').first().locator('button:has-text("Spara")')); await go(ID);
  assert((await ia.locator('.id-recapture').innerText()).includes('återförs'), 'investeraravdrag: återföring');
  await ia.locator('button:has-text("KU28 lämnad")').click(); await flash('Kontrolluppgiften är markerad som lämnad');
  log('Del 2: investeraravdrag – villkor för företaget, hälften av betalt upp till 650 000 kr, 40 %-gränsen, återföring vid avyttring och KU28');

  // ================= Del 3: insamlingar och lotterier =================
  const FR = B + '/forening/insamling';
  const year = async (y, purpose, costs) => {
    await go(FR);
    const f = owner.locator('form:has(button:has-text("Spara år"))');
    await f.locator('input[name=year]').fill(String(y)); await f.locator('input[name=total_income]').fill('100000');
    await f.locator('input[name=purpose_paid]').fill(purpose); await f.locator('input[name=fundraising_costs]').fill(costs); await f.locator('input[name=admin_costs]').fill('10000');
    await f.locator('button:has-text("Spara år")').click();
  };
  await year(YEAR - 1, '70000', '20000'); await flash('70 % till ändamålet, 30 % kostnader (utanför kraven för 90-konto)');
  await year(YEAR - 2, '70000', '20000'); await flash('Året är sparat');
  await year(YEAR - 3, '70000', '20000'); await flash('Året är sparat');
  await go(FR);
  assert((await owner.locator('.fr-streak').innerText()).includes('kan återkallas'), 'insamling: tre år över 25 %');
  const to = new Date(); to.setFullYear(to.getFullYear() + 4);
  await owner.fill('input[name=municipality]', 'Göteborg'); await owner.fill('input[name=valid_to]', iso(to)); await owner.fill('input[name=controller]', 'Karin Kontroll');
  await post(owner.locator('button:has-text("Lägg till registrering")'));
  const lottery = async (name, stakes, prize, book) => {
    await go(FR);
    const f = owner.locator('form:has(button:has-text("Registrera lotteri"))');
    await f.locator('input[name=name]').fill(name); await f.locator('input[name=stakes]').fill(stakes); await f.locator('input[name=prize_value]').fill(prize); await f.locator('input[name=max_cash_prize]').fill('1000');
    if (book) await f.locator('input[name=book]').check();
    await f.locator('button:has-text("Registrera lotteri")').click();
  };
  await lottery('Vårlotteri', '10000', '3000'); await flash('under 35 %');
  await lottery('Vårlotteri', '10000', '4000', true); await flash('vinstvärde 40 %');
  await lottery('Storlotteri', '2000000', '800000'); await flash('överstiger 33 1/3 prisbasbelopp');
  await go(FR);
  assert(num(await owner.locator('tr.fr-reg .fr-used').innerText()) === 10000, 'lotteri: använt');
  await post(owner.locator('tr.fr-lottery[data-name="Vårlotteri"] button:has-text("Redovisat")')); await go(FR);
  assert((await owner.locator('tr.fr-lottery[data-name="Vårlotteri"] .fr-reported').count()) === 1, 'lotteri: redovisat');
  log('Del 3: insamlingar och lotterier – 75/25-kravet med tre år i följd, vinstvärde 35–50 %, omsättningsgräns och redovisning till kontrollanten');

  // ================= Del 4: VMB för resetjänster =================
  const TV = B + '/vmb/resor';
  const trip = async (name, price) => {
    await go(TV);
    const f = owner.locator('form:has(button:has-text("Registrera resa"))');
    await f.locator('input[name=name]').fill(name); await f.locator('input[name=departs_on]').fill(day(10)); await f.locator('input[name=returns_on]').fill(day(3)); await f.locator('input[name=price]').fill(price);
    await post(f.locator('button:has-text("Registrera resa")'));
  };
  const cost = async (name, supplier, amount, outside) => {
    await go(TV);
    const f = owner.locator(`.tv-trip[data-name="${name}"] form:has(button:has-text("Lägg till kostnad"))`);
    await f.locator('input[name=supplier]').fill(supplier); await f.locator('input[name=amount]').fill(amount);
    if (outside) await f.locator('input[name=outside_eu]').check();
    await post(f.locator('button:has-text("Lägg till kostnad")'));
  };
  await trip('Thailandresa', '12500');
  await cost('Thailandresa', 'Flygbolaget', '6000', true);
  await cost('Thailandresa', 'Hotellet', '4000', false);
  await go(TV);
  await owner.locator('.tv-trip[data-name="Thailandresa"] button:has-text("Bokför resan")').click();
  await flash('marginal 2 500,00 kr, moms 200,00 kr, beskattningsunderlag 800,00 kr, undantaget (utanför EU) 1 500,00 kr');
  await trip('Weekend', '3000');
  await cost('Weekend', 'Hotellet', '3500', false);
  await go(TV);
  await owner.locator('.tv-trip[data-name="Weekend"] button:has-text("Bokför resan")').click();
  await flash('moms 0,00 kr, beskattningsunderlag 0,00 kr');
  await go(TV);
  assert(num(await owner.locator('.tv-vat').innerText()) === 200 && num(await owner.locator('.tv-base').innerText()) === 800 && num(await owner.locator('.tv-exempt').innerText()) === 1500, 'resor: summor ' + (await text(owner)).slice(0, 600));
  assert((await owner.locator('.tv-trip[data-name="Weekend"] button:has-text("Lägg till kostnad")').count()) === 0, 'resor: låst efter bokföring');
  log('Del 4: VMB för resetjänster – marginal per resa, 20 % moms, undantag för del utanför EU och negativ marginal utan moms');

  // ================= Del 5: taxi =================
  await addEmp(B, 'Tore', 'Taxiförare', pnr('19880808', false, 43));
  const TX = B + '/taxi';
  await go(TX);
  await owner.fill('input[name=regno]', 'ABC123'); await owner.fill('input[name=taxameter_id]', 'TX-1'); await owner.fill('input[name=central]', 'Taxicentralen'); await owner.fill('input[name=commission_pct]', '40');
  await post(owner.locator('button:has-text("Lägg till bil")'));
  const shift = async (no, cash, card) => {
    await go(TX);
    const f = owner.locator('form:has(button:has-text("Bokför körpass"))');
    await f.locator('select[name=employee_id]').selectOption({ label: 'Tore Taxiförare' });
    await f.locator('input[name=pass_no]').fill(String(no)); await f.locator('input[name=cash]').fill(cash); await f.locator('input[name=card]').fill(card);
    await f.locator('button:has-text("Bokför körpass")').click();
  };
  await shift(1001, '530', '1060'); await flash('Körpasset är bokfört – 1 590,00 kr varav moms 6 % 90,00 kr');
  await shift(1003, '', '1060'); await flash('Körpasset är bokfört');
  await shift(1003, '', '100'); await flash('Körpass 1003 finns redan för ABC123');
  await go(TX);
  const car = owner.locator('tr.tx-vehicle[data-regno="ABC123"]');
  assert((await car.locator('.tx-missing').innerText()).includes('1002') && (await owner.locator('.tx-attention').innerText()).startsWith('1 '), 'taxi: saknat körpass ' + (await car.innerText()));
  await car.locator('input[name=reported_total]').fill('2650'); await post(car.locator('button:has-text("Spara")')); await go(TX + `?month=${MONTHSTR}`);
  assert((await car.getAttribute('data-rec')) === 'ok', 'taxi: avstämning');
  await shift(1002, '', '212'); await flash('Körpasset är bokfört');
  await go(TX);
  assert((await car.getAttribute('data-rec')) === 'diff' && (await car.locator('.tx-missing').innerText()).includes('Inga'), 'taxi: differens efter nytt körpass');
  assert(num(await owner.locator('tr.tx-driver[data-name="Tore Taxiförare"] .tx-commission').innerText()) === 1080, 'taxi: provision 40 % av 2 700');
  await owner.goto(B + '/lon'); await owner.fill('input[name=period]', `${YEAR}-${MM}`); await owner.fill('input[name=payment_date]', `${YEAR}-${MM}-25`);
  await owner.click('button:has-text("Ny lönekörning")'); await owner.waitForURL(/\/lon\/\d+/);
  await go(TX);
  await owner.locator('tr.tx-driver[data-name="Tore Taxiförare"] button:has-text("på lönen")').click();
  await flash('Provision 1 080,00 kr är lagd på lönen');
  await go(TX);
  assert((await owner.locator('tr.tx-driver[data-name="Tore Taxiförare"]').innerText()).includes('Klar'), 'taxi: provision klar');
  log('Del 5: taxi – körpass bokförda med 6 % moms, saknade körpassnummer, avstämning mot redovisningscentralen och provision på lönen');

  await browser.close(); mailServer.close(); viesServer.close();
  console.log('Omgång 54: alla steg gick igenom');
})().catch((e) => { console.error(e); process.exit(1); });
