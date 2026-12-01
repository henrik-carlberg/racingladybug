// E2E: lägger in skattetabell 32 för ett år (hämtad från Skatteverket med riktig tid) innan testerna körs med låst klocka.
// Finns inte årets tabell ännu används föregående års rader för året. Används bara av tests/e2e/run-all.sh.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
for (const f of ['.env.local', '.env']) {
  const p = path.join(root, f);
  if (!process.env.DATABASE_URL && fs.existsSync(p)) for (const line of fs.readFileSync(p, 'utf8').split('\n')) { const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^"|"$/g, ''); }
}
const year = Number(process.argv[2]);
const DATASET = 'https://skatteverket.entryscape.net/rowstore/dataset/88320397-5c32-4c16-ae79-d36d95b17b95/json';
async function fetchRows(y) {
  const rows = [];
  let url = `${DATASET}?${new URLSearchParams({ 'år': String(y), tabellnr: '32', _limit: '500' })}`;
  while (url) { const r = await fetch(url); if (!r.ok) throw new Error(`Skatteverket ${r.status}`); const d = await r.json(); rows.push(...d.results); url = d.results.length ? d.next ?? null : null; }
  return rows.filter((r) => r['antal dgr'] === '30B' || r['antal dgr'] === '30%');
}
const sql = postgres(process.env.DATABASE_URL);
let rows = [];
try {
  rows = await fetchRows(year);
  if (!rows.length) rows = await fetchRows(year - 1);
} catch (e) {
  // Går Skatteverket inte att nå räcker det att tabellen redan finns i databasen
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM tax_table_rows WHERE year = ${year} AND table_no = 32`;
  if (n) { console.log(`Skattetabell 32 för ${year} finns redan (${n} rader)`); await sql.end(); process.exit(0); }
  throw e;
}
if (!rows.length) throw new Error(`Ingen skattetabell 32 för ${year} eller ${year - 1}`);
for (const r of rows) {
  const columns = []; for (let i = 1; i <= 7; i++) { const v = r[`kolumn ${i}`]; if (v === undefined || v === '') break; columns.push(Number(v)); }
  await sql`INSERT INTO tax_table_rows ${sql({ year, table_no: 32, kind: r['antal dgr'] === '30B' ? 'B' : '%', income_from: Number(r['inkomst fr.o.m.']), income_to: r['inkomst t.o.m.'] ? Number(r['inkomst t.o.m.']) : 2147483647, columns })} ON CONFLICT DO NOTHING`;
}
console.log(`Skattetabell 32 för ${year}: ${rows.length} rader`);
await sql.end();
