// E2E omgång 43: skatteprognos, rörelsekapital, dröjsmålsränta, årsstämma, attestordning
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

  // ── Del 1: skatteprognos och fyllnadsinbetalning ──
  const TF = await newCompany('Skatteprognos AB', '560310000');
  await voucher(TF, 'Försäljning', [[1930, 1500000], [3001, -1200000], [2611, -300000]], day(0));
  await voucher(TF, 'Kostnader', [[5010, 200000], [1930, -200000]], day(0));
  await owner.goto(TF + '/skatt'); await owner.fill('input[name=monthly]', '10000'); await owner.click('form:has(input[name=monthly]) button'); await owner.waitForURL(/ok=/);
  await owner.goto(TF + '/skatt/prognos');
  const tax = num(await owner.locator('.tf-tax').innerText()), paid = num(await owner.locator('.tf-paid').innerText()), diff = num(await owner.locator('.tf-diff').innerText());
  if (paid !== 120000 || Math.abs(diff - (tax - paid)) > 0.01 || !(tax >= 206000)) throw new Error(`skatteprognos: ${tax} ${paid} ${diff}`);
  const pays = owner.locator('li.tf-payment');
  if ((await pays.count()) !== 2 || (await pays.first().getAttribute('data-date')) !== `${YEAR + 1}-02-12` || (await pays.nth(1).getAttribute('data-date')) !== `${YEAR + 1}-05-03`) throw new Error('skatteprognos: två inbetalningar');
  if (num(await pays.nth(1).locator('strong').innerText()) !== 30000 || num(await pays.first().locator('strong').innerText()) !== diff - 30000) throw new Error('skatteprognos: 30 000 kr till maj');
  await owner.goto(TF + '/skatt/prognos?pfond=25');
  if (!(num(await owner.locator('.tf-tax').innerText()) < tax)) throw new Error('skatteprognos: periodiseringsfond');
  await owner.goto(TF + '/skatt/prognos');
  await owner.fill('form:has(button:has-text("Bokför inbetalning")) input[name=amount]', '20000'); await owner.click('button:has-text("Bokför inbetalning till skattekontot")'); await owner.locator('text=Fyllnadsinbetalningen är bokförd').waitFor();
  if (!(await text(owner)).includes('Fyllnadsinbetalningar bokförda hittills: 20 000,00')) throw new Error('skatteprognos: bokförd inbetalning');
  log('Del 1: skatteprognos mot preliminärskatt, fyllnadsinbetalning i två steg och bokförd inbetalning');

  // ── Del 2: rörelsekapital ──
  const WC = await newCompany('Rörelsekapital AB', '560320000');
  const pme = (() => { const d = new Date(); d.setDate(0); return d.toLocaleDateString('sv-SE'); })(); // föregående månads sista dag
  if (Number(pme.slice(0, 4)) < YEAR) await addFy(WC, YEAR - 1);
  await voucher(WC, 'Kundfaktura', [[1510, 125000], [3001, -100000], [2611, -25000]], pme);
  await voucher(WC, 'Leverantörsfaktura', [[4010, 40000], [2641, 10000], [2440, -50000]], pme);
  await voucher(WC, 'Lagerinköp', [[1460, 20000], [1930, -20000]], pme);
  await owner.goto(WC + '/rapporter/rorelsekapital');
  const wc = async (c) => num(await owner.locator(`.wc-${c}`).innerText());
  if ((await wc('dso')) !== 365 || (await wc('dio')) !== 182.5 || (await wc('dpo')) !== 365 || (await wc('ccc')) !== 182.5 || (await wc('tied')) !== 95000) throw new Error('rörelsekapital: ' + [await wc('dso'), await wc('dio'), await wc('dpo'), await wc('ccc'), await wc('tied')].join(' '));
  await owner.goto(WC + '/rapporter/rorelsekapital?dso=73&dio=0&dpo=0');
  if (num(await owner.locator('.wc-release-total').innerText()) !== 25000) throw new Error('rörelsekapital: frigjort kapital ' + await owner.locator('.wc-release').innerText());
  log('Del 2: rörelsekapital med kundkredit, lager, leverantörskredit, kassacykel och frigjort kapital');

  // ── Del 3: dröjsmålsränta och räntefakturor ──
  const LI = await newCompany('Ränteföretaget AB', '560330000');
  await owner.goto(LI + '/kunder'); await owner.fill('input[name=name]', 'Seg Betalare AB'); await owner.fill('input[name=orgnr]', orgnrFor('556677889'));
  await owner.click('button:has-text("Spara kund")'); await owner.waitForURL(/ok=/);
  await owner.goto(LI + '/kunder'); await owner.fill('input[name=name]', 'Privat Person'); await owner.click('button:has-text("Spara kund")'); await owner.waitForURL(/ok=/);
  await invoice(LI, 'Seg Betalare AB', 10000, day(70));
  await invoice(LI, 'Privat Person', 4000, day(70));
  await owner.goto(LI + '/drojsmalsranta');
  if ((await owner.locator('.li-rate').innerText()).trim() !== '10 %') throw new Error('ränta: referensränta + 8');
  const seg = owner.locator('section.li-customer[data-name="Seg Betalare AB"]');
  if (num(await seg.locator('.li-amount').innerText()) !== Math.round(12500 * 0.10 * 40 / 365 * 100) / 100) throw new Error('ränta: 40 dagar på 12 500 kr ' + await seg.innerText());
  if (!(await owner.locator('section.li-customer[data-name="Privat Person"]').innerText()).includes('Privatperson')) throw new Error('ränta: privatperson spärrad');
  await seg.locator('button:has-text("Skapa räntefaktura")').click(); await owner.waitForURL(/fakturor\/\d+\?ok/);
  const ri = await text(owner);
  if (!ri.includes('Dröjsmålsränta 10 % på faktura') || !ri.includes('40 dagar')) throw new Error('ränta: räntefakturan ' + ri.slice(0, 600));
  await owner.goto(LI + '/drojsmalsranta');
  if (await owner.locator('section.li-customer[data-name="Seg Betalare AB"]').count()) throw new Error('ränta: redan debiterad');
  await owner.locator('section.li-customer[data-name="Privat Person"] button:has-text("Efterskänk")').click(); await owner.locator('text=Räntan är efterskänkt').waitFor();
  if (await owner.locator('section.li-customer').count()) throw new Error('ränta: inget kvar');
  if ((await owner.locator('table.li-history tr[data-waived="1"]').count()) !== 1) throw new Error('ränta: historik');
  log('Del 3: dröjsmålsränta enligt räntelagen, räntefaktura, spärr för privatperson och efterskänkt ränta');

  // ── Del 4: årsstämma ──
  const AG = await newCompany('Stämmobolaget AB', '560340000');
  await addFy(AG, YEAR - 1);
  await voucher(AG, 'Balanserad vinst', [[1930, 50000], [2091, -50000]], `${YEAR - 1}-06-30`);
  await owner.goto(AG + '/arsstamma');
  const agStep = async (k) => owner.locator(`li.agm-step[data-key="${k}"]`).getAttribute('data-status');
  if (!(await text(owner)).includes(`senast ${YEAR}-06-30`)) throw new Error('årsstämma: sista dag');
  await owner.fill('form:has(button:has-text("Planera årsstämman")) input[name=date]', `${YEAR}-05-15`); await owner.fill('input[name=place]', 'Kontoret');
  await owner.click('button:has-text("Planera årsstämman")'); await owner.locator('text=Årsstämman är planerad').waitFor();
  if (!(await text(owner)).includes(`Kallelse ${YEAR}-04-03 – ${YEAR}-04-17`)) throw new Error('årsstämma: kallelsefönster ' + (await text(owner)).slice(0, 800));
  await owner.fill('form:has(button:has-text("Registrera kallelsen")) input[name=date]', `${YEAR}-04-10`); await owner.click('button:has-text("Registrera kallelsen")'); await owner.locator('text=Kallelsen är registrerad').waitFor();
  await owner.fill('form:has(button:has-text("Bokför beslutet")) input[name=amount]', '10000'); await owner.click('button:has-text("Bokför beslutet")'); await owner.locator('text=Den beslutade utdelningen är bokförd').waitFor();
  await owner.fill('form:has(button:has-text("Registrera inlämningen")) input[name=date]', `${YEAR}-06-01`); await owner.click('button:has-text("Registrera inlämningen")'); await owner.locator('text=Inlämningen är registrerad').waitFor();
  for (const [k, st] of [['meeting', 'done'], ['notice', 'done'], ['held', 'todo'], ['dividend', 'done'], ['filed', 'done']]) if ((await agStep(k)) !== st) throw new Error(`årsstämma: steg ${k} ${await agStep(k)}`);
  await owner.locator('.agm-dividend a').first().click(); await owner.waitForURL(/verifikationer\/\d+/);
  if (!(await text(owner)).includes('Beslutad utdelning')) throw new Error('årsstämma: utdelningsverifikation');
  await owner.goto(AG + '/styrelsemoten'); if (!(await text(owner)).includes(`${YEAR}-05-15`)) throw new Error('årsstämma: mötet finns bland styrelsemötena');
  log('Del 4: årsstämma med frister, kallelsefönster, utdelningsbeslut, inlämning och mötet med dagordning');

  // ── Del 5: attestordning med beloppsgränser ──
  const AO = await newCompany('Attestbolaget AB', '560350000');
  await owner.goto(AO + '/leverantorer'); await owner.fill('input[name=name]', 'Dyr Leverantör AB'); await owner.click('button:has-text("Spara leverantör")'); await owner.waitForURL(/ok=/);
  await owner.goto(AO + '/leverantorsfakturor/ny');
  await owner.selectOption('select[name=supplier_id]', { label: 'Dyr Leverantör AB' });
  await owner.fill('input[name=invoice_number]', 'AO-1'); await owner.fill('input[name=invoice_date]', day(1)); await owner.fill('input[name=due_date]', day(-30));
  await owner.fill('input[name=total]', '10000'); await owner.locator('input[name=total]').blur(); await owner.fill('input[name=vat]', '2000');
  await owner.fill('input[name=account_0]', '4010'); await owner.fill('input[name=amount_0]', '8000');
  await owner.click('button:has-text("Registrera och bokför")'); await owner.waitForURL(/ok=/);
  const siUrl = owner.url().split('?')[0];
  const setLimit = async (kind, max) => {
    await owner.goto(AO + '/installningar/attestordning');
    await owner.selectOption('form:has(button:has-text("Spara attesträtt")) select[name=kind]', kind); await owner.fill('input[name=max_amount]', max);
    await owner.click('button:has-text("Spara attesträtt")'); await owner.locator('text=Attesträtten är sparad').waitFor();
  };
  await setLimit('supplier_invoice', '5000');
  if (!nb(await owner.locator('table.ao-limits td[data-kind="supplier_invoice"]').first().innerText()).includes('5000,00')) throw new Error('attestordning: gränsen visas');
  await owner.goto(siUrl); await owner.click('button:has-text("Attestera för betalning")'); await owner.waitForURL(/error=/);
  if (!(await text(owner)).includes('överstiger din attesträtt')) throw new Error('attestordning: över gränsen ska stoppas ' + (await text(owner)).slice(0, 400));
  await setLimit('supplier_invoice', '20000');
  await owner.goto(siUrl); await owner.click('button:has-text("Attestera för betalning")'); await owner.locator('text=Fakturan är attesterad för betalning').waitFor();
  await owner.goto(AO + '/kontinuitetsplan');
  if (!(await owner.locator('.ct-attest li[data-kind="supplier_invoice"]').innerText()).includes('ensamberoende')) throw new Error('attestordning: kontinuitetsplanen');
  log('Del 5: attestordning med beloppsgräns per person, stopp över gränsen och ensamberoende i kontinuitetsplanen');

  //@@NEXT@@
  await browser.close(); mailServer.close(); viesServer.close();
  console.log('Omgång 43: alla steg gick igenom');
})().catch((e) => { console.error(e); process.exit(1); });
