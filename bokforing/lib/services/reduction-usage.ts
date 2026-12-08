import 'server-only';
import type { sql, Tx } from '@/lib/db';
import { COMBINED_MAX, REDUCTION } from '@/lib/rotrut';

/** Lås för köparens ROT/RUT-tak – samma nyckel i alla moduler så att två fakturor inte kan överskrida taket samtidigt */
export const lockBuyer = (tx: Tx, companyId: number, pnr: string) => tx`SELECT pg_advisory_xact_lock(hashtext(${'cleaning_rut:' + companyId + ':' + pnr}))`;

/** ROT och RUT som redan har getts köparen under året i branschmodulerna (öre) */
export async function reductionUsed(db: Tx | typeof sql, companyId: number, pnr: string, year: string) {
  const [u] = await db<{ rot: number; rut: number }[]>`SELECT
    (SELECT coalesce(sum(rot),0)::float8 FROM inst_orders WHERE company_id = ${companyId} AND kind = 'private' AND pnr = ${pnr} AND to_char(invoiced_on,'YYYY') = ${year})
    + (SELECT coalesce(sum(j.rot),0)::float8 FROM ch_jobs j JOIN ch_properties p ON p.id = j.property_id WHERE j.company_id = ${companyId} AND p.pnr = ${pnr} AND to_char(j.day,'YYYY') = ${year})
    + (SELECT coalesce(sum(rot),0)::float8 FROM ls_jobs WHERE company_id = ${companyId} AND pnr = ${pnr} AND to_char(invoiced_on,'YYYY') = ${year})
    + (SELECT coalesce(sum(rot),0)::float8 FROM gl_jobs WHERE company_id = ${companyId} AND pnr = ${pnr} AND to_char(day,'YYYY') = ${year}) AS rot,
    (SELECT coalesce(sum(i.rut),0)::float8 FROM cleaning_invoices i JOIN cleaning_contracts c ON c.id = i.contract_id WHERE i.company_id = ${companyId} AND c.pnr = ${pnr} AND left(i.period, 4) = ${year})
    + (SELECT coalesce(sum(rut),0)::float8 FROM mv_jobs WHERE company_id = ${companyId} AND pnr = ${pnr} AND to_char(invoiced_on,'YYYY') = ${year})
    + (SELECT coalesce(sum(rut),0)::float8 FROM gd_jobs WHERE company_id = ${companyId} AND pnr = ${pnr} AND to_char(day,'YYYY') = ${year})
    + (SELECT coalesce(sum(rut),0)::float8 FROM np_plantings WHERE company_id = ${companyId} AND pnr = ${pnr} AND to_char(day,'YYYY') = ${year}) AS rut`;
  return u;
}
/** Kvar av köparens RUT-utrymme: RUT-taket och det gemensamma ROT+RUT-taket */
export const rutRemaining = (u: { rot: number; rut: number }) => Math.max(0, Math.min(REDUCTION.rut.maxPerYear - u.rut, COMBINED_MAX - u.rot - u.rut));
export const rotRemaining = (u: { rot: number; rut: number }) => Math.max(0, Math.min(REDUCTION.rot.maxPerYear - u.rot, COMBINED_MAX - u.rot - u.rut));
