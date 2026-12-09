// E2E: översikten visar bara siffror och genvägar som användaren har behörighet till
const YR = new Date().getFullYear(); // testerna räknar år från dagens datum (2026 i de ursprungliga testerna)
// ens när formuläret skickas utan JavaScript.
const { chromium } = require('playwright');
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const log = (...a) => console.log('✔', ...a);
const assert = (c, m) => { if (!c) throw new Error(m); };
const waitMsg = (page, text) => page.waitForURL((u) => decodeURIComponent(u.toString()).replace(/ /g, ' ').includes(text), { timeout: 20000 });
const text = async (page) => { await page.waitForLoadState('networkidle').catch(() => {}); const sel = (await page.locator('main').count()) ? 'main' : 'body'; return (await page.locator(sel).first().innerText()).replace(/\s+/g, ' ').replace(/ /g, ' '); };

async function login(browser, email, password, opts = {}) {
  const p = await (await browser.newContext(opts)).newPage();
  p.setDefaultTimeout(20000);
  await p.goto(BASE + '/login');
  await p.fill('input[name=email]', email);
  await p.fill('input[name=password]', password);
  await p.click('form button:has-text("Logga in")');
  await p.waitForURL(BASE + '/');
  return p;
}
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

(async () => {
  const browser = await chromium.launch();
  const owner = await login(browser, 'agare@example.com', 'hemligtlosen1');
  const B = `${BASE}/c/1`;
  const stamp = Date.now();

  // Ägaren ser alla siffror
  await owner.goto(B);
  const full = await text(owner);
  for (const s of ['Bank och kassa', 'Resultat i år', 'Senaste verifikationer', 'Kunder ska betala', 'Du ska betala', 'Kör lön', 'Stäm av banken'])
    assert(full.includes(s), `ägaren ser "${s}"`);
  log('ägaren ser hela översikten');

  // Konsult som bara får fakturera
  const kons = await accept(browser, await invite(owner, B, `fakt.${stamp}@example.com`, 'accountant'), 'Fia Fakturerare', 'fakturalosen1');
  await owner.goto(B + '/installningar');
  const row = owner.locator('tr:has-text("Fia Fakturerare")');
  await row.locator('summary').click();
  for (const p of ['purchasing', 'attest', 'payments', 'payroll', 'ledger']) await row.locator(`input[value=${p}]`).uncheck();
  await row.locator('button:has-text("Spara behörigheter")').click();
  await waitMsg(owner, 'Behörigheterna är sparade');
  await kons.goto(B);
  const dash = await text(kons);
  assert(dash.includes('Kunder ska betala') && dash.includes('Skicka faktura'), 'översikten visar fakturering: ' + dash);
  for (const hidden of ['Bank och kassa', 'Resultat i år', 'Senaste verifikationer', 'Se diagram och nyckeltal', 'Du ska betala', 'Kör lön', 'Stäm av banken', 'Leverantörsfaktura'])
    assert(!dash.includes(hidden), `översikten döljer "${hidden}" utan behörighet`);
  log('fakturakonsulten ser bara kundfordringar och fakturagenvägar');

  // Konsult som bara får sköta lön
  const lon = await accept(browser, await invite(owner, B, `lon.${stamp}@example.com`, 'accountant'), 'Lo Lönesson', 'lonelosen12');
  await owner.goto(B + '/installningar');
  const row2 = owner.locator('tr:has-text("Lo Lönesson")');
  await row2.locator('summary').click();
  for (const p of ['invoicing', 'purchasing', 'attest', 'payments', 'ledger']) await row2.locator(`input[value=${p}]`).uncheck();
  await row2.locator('button:has-text("Spara behörigheter")').click();
  await waitMsg(owner, 'Behörigheterna är sparade');
  await lon.goto(B);
  const dash2 = await text(lon);
  assert(dash2.includes('Kör lön'), 'lönekonsulten ser lönegenvägen');
  for (const hidden of ['Läget just nu', 'Bank och kassa', 'Resultat i år', 'Kunder ska betala', 'Du ska betala', 'Senaste verifikationer', 'Skicka faktura'])
    assert(!dash2.includes(hidden), `lönekonsulten ser inte "${hidden}"`);
  log('lönekonsulten ser varken banksaldo, resultat eller verifikationer');

  await browser.close();
  console.log('Översiktens behörigheter: alla kontroller gick igenom');
})().catch((e) => { console.error('✘', e.message); process.exit(1); });
