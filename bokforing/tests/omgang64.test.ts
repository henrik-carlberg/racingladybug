import { describe, expect, it } from 'vitest';
import { invoiceLines as moveInvoice, reserveLines, rutOf, settleLines, storageLines } from '@/lib/moving';
import { calloutLines, contractLines, jobLines, recognizeLines, seasonMonths, share } from '@/lib/garden';
import { costLines as busCost, indexed, overDriveLimit, parseIndex, tripLines } from '@/lib/bus';
import { amortLines, capitalizeLines, fundShare, monthlyAmort, monthsBetween, parseRate, payoutLines, toSek } from '@/lib/game-studio';
import { chairLines, depositLines, noShowLines, saleLines, sessionLines } from '@/lib/tattoo';
import { COMBINED_MAX, REDUCTION } from '@/lib/rotrut';

const sum = (l: { amount: number }[]) => l.reduce((s, x) => s + x.amount, 0);
const at = (l: { account: number; amount: number }[], a: number) => l.filter((x) => x.account === a).reduce((s, x) => s + x.amount, 0);

describe('flyttfirma', () => {
  it('RUT bara på arbetet, nedåt till hela kronor och inom taket', () => {
    expect(rutOf(1000000, 7500000)).toBe(625000); // 10 000 kr arbete → 12 500 inkl. moms → 6 250 RUT
    expect(rutOf(1000099, 7500000)).toBe(625000);
    expect(rutOf(1000000, 300050)).toBe(300000);
    expect(rutOf(1000000, 0)).toBe(0);
  });
  it('faktura: material och resa utan RUT, balanserar', () => {
    const r = moveInvoice({ labour: 1000000, material: 100000, travel: 50000, rut: 625000 });
    expect(r.net).toBe(1150000); expect(r.vat).toBe(287500); expect(r.gross).toBe(1437500);
    expect(at(r.lines, 1510)).toBe(812500); expect(at(r.lines, 1513)).toBe(625000); expect(at(r.lines, 3147)).toBe(-100000); expect(at(r.lines, 3145)).toBe(-1050000);
    expect(sum(r.lines)).toBe(0);
  });
  it('magasinering 25 % moms ur bruttot', () => { const r = storageLines(125000); expect(r.vat).toBe(25000); expect(sum(r.lines)).toBe(0); });
  it('skada: avsättning och reglering mot försäkring', () => {
    expect(sum(reserveLines(500000))).toBe(0);
    const s = settleLines({ reserve: 500000, paid: 600000, insurance: 400000, bank: 1930 });
    expect(at(s, 2292)).toBe(500000); expect(at(s, 1930)).toBe(-200000); expect(at(s, 6392)).toBe(-300000); expect(sum(s)).toBe(0);
  });
});

describe('trädgård', () => {
  it('säsongen november–mars korsar årsskiftet', () => { expect(seasonMonths(2026)).toEqual(['2026-11', '2026-12', '2027-01', '2027-02', '2027-03']); });
  it('trädgårdsjobb: växter utan RUT', () => {
    const rut = rutOf(400000, 7500000); const r = jobLines({ labour: 400000, plants: 200000, rut });
    expect(rut).toBe(250000); expect(r.vat).toBe(150000); expect(at(r.lines, 1510)).toBe(500000); expect(sum(r.lines)).toBe(0);
  });
  it('avtal i förskott och jämn intäktsföring', () => {
    const c = contractLines(2500000); expect(c.net).toBe(2000000); expect(at(c.lines, 2477)).toBe(-2000000); expect(sum(c.lines)).toBe(0);
    expect(share(2000000, 5)).toBe(400000); expect(share(0, 0)).toBe(0); expect(sum(recognizeLines(400000))).toBe(0); expect(sum(calloutLines(62500).lines)).toBe(0);
  });
});

describe('buss', () => {
  it('6 % moms och indexuppräkning', () => {
    const r = tripLines(1000000); expect(r.vat).toBe(60000); expect(sum(r.lines)).toBe(0);
    expect(indexed(10000000, 300, 315)).toBe(10500000); expect(parseIndex('345,67')).toBe(345.67); expect(parseIndex('0')).toBeNull();
  });
  it('kostnad per buss med ingående moms', () => { const r = busCost(125000, 'fuel', 1930); expect(at(r.lines, 5643)).toBe(100000); expect(sum(r.lines)).toBe(0); });
  it('kör- och vilotid över 9 timmar', () => { expect(overDriveLimit(9)).toBe(false); expect(overDriveLimit(9.25)).toBe(true); });
});

describe('spelstudio', () => {
  it('aktivering i AB flyttar samma belopp till fonden', () => {
    const l = capitalizeLines(1000000, true); expect(at(l, 1013)).toBe(1000000); expect(at(l, 3800)).toBe(-1000000); expect(at(l, 2091)).toBe(1000000); expect(at(l, 2089)).toBe(-1000000); expect(sum(l)).toBe(0);
    expect(capitalizeLines(1000000, false).length).toBe(2);
  });
  it('avskrivning löser upp fonden och sista månaden tar resten', () => {
    expect(monthlyAmort(1000000, 3, 0, 0)).toBe(333333); expect(monthlyAmort(1000000, 3, 666666, 2)).toBe(333334); expect(monthlyAmort(1000000, 3, 1000000, 3)).toBe(0);
    expect(fundShare(333333, 1000000, 500000)).toBe(166667); expect(fundShare(100, 0, 0)).toBe(0);
    const l = amortLines(333333, 333333); expect(at(l, 2089)).toBe(333333); expect(at(l, 2091)).toBe(-333333); expect(sum(l)).toBe(0);
  });
  it('utbetalning i valuta till kursen vid utbetalningen', () => {
    expect(parseRate('10,9123')).toBe(10.9123); expect(toSek(100000, 10.5)).toBe(1050000); expect(sum(payoutLines(1050000, 1930))).toBe(0);
    expect(monthsBetween('2024-12-07', '2026-12-07')).toBe(24); expect(monthsBetween('2024-12-08', '2026-12-07')).toBe(23);
  });
});

describe('tatuering', () => {
  it('handpenning momsas vid betalning och avräknas vid sessionen', () => {
    const d = depositLines(100000, 1930); expect(d.vat).toBe(20000); expect(sum(d.lines)).toBe(0);
    const s = sessionLines({ gross: 500000, deposit: 100000, bank: 1930 });
    expect(s.due).toBe(400000); expect(at(s.lines, 2478)).toBe(80000); expect(at(s.lines, 2611)).toBe(-80000); expect(at(s.lines, 3154)).toBe(-400000); expect(sum(s.lines)).toBe(0);
  });
  it('utebliven kund: handpenningen blir intäkt utan ny moms', () => { const n = noShowLines(100000); expect(n.net).toBe(80000); expect(at(n.lines, 2611)).toBe(0); expect(sum(n.lines)).toBe(0); });
  it('eftervård och stolhyra', () => { expect(sum(saleLines(25000, 1930).lines)).toBe(0); const c = chairLines(400000); expect(c.vat).toBe(100000); expect(sum(c.lines)).toBe(0); });
});

describe('gemensamt ROT/RUT-tak', () => {
  it('RUT-taket och det gemensamma taket är 75 000 kr', () => { expect(REDUCTION.rut.maxPerYear).toBe(7500000); expect(COMBINED_MAX).toBe(7500000); });
});
