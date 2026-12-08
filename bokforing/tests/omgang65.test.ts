import { describe, expect, it } from 'vitest';
import { cancelFee, depositLines as confDeposit, invoiceLines as confInvoice, split } from '@/lib/conference';
import { dayLines as skiDay, passLines, perDay, seasonMonths, snowLines, currentSeason } from '@/lib/ski';
import { cardLines, cardShare, monthIndex, partySplit, salesLines } from '@/lib/amusement';
import { adLines, feeLines, publishLines, sponsorLines, validEuVat } from '@/lib/media';
import { amountOf, margin, parseKg, purchaseLines, saleLines } from '@/lib/recycling';

const sum = (l: { amount: number }[]) => l.reduce((s, x) => s + x.amount, 0);
const at = (l: { account: number; amount: number }[], a: number) => l.filter((x) => x.account === a).reduce((s, x) => s + x.amount, 0);

describe('konferens', () => {
  it('paketpriset fördelas på logi 12 % och konferens 25 % efter listpriserna', () => {
    const s = split(212000, 100000, 80000); // listpriser inkl. moms 1 120 och 1 000 kr
    expect(s.lodging).toBe(112000); expect(s.conf).toBe(100000); expect(s.vat12).toBe(12000); expect(s.vat25).toBe(20000);
    expect(split(100000, 0, 50000).lodging).toBe(0);
  });
  it('handpenning momsas fördelat och avräknas på fakturan', () => {
    const d = confDeposit(212000, 100000, 80000, 1930); expect(sum(d.lines)).toBe(0); expect(at(d.lines, 2481)).toBe(-180000);
    const r = confInvoice({ guests: 10, packageGross: 212000, lodgingNet: 100000, confNet: 80000, food: 11200, drinks: 12500, fee: cancelFee(2, 212000), deposit: 212000, depVat12: d.vat12, depVat25: d.vat25 });
    expect(cancelFee(2, 212000)).toBe(212000);
    expect(r.total).toBe(2120000 + 11200 + 12500 + 212000); expect(r.due).toBe(r.total - 212000);
    expect(at(r.lines, 3158)).toBe(-1000000); expect(at(r.lines, 3162)).toBe(-169600); expect(sum(r.lines)).toBe(0);
  });
});

describe('skidanläggning', () => {
  it('säsongen december–april och aktuell säsong', () => {
    expect(seasonMonths(2026)).toEqual(['2026-12', '2027-01', '2027-02', '2027-03', '2027-04']);
    expect(currentSeason('2027-02-10')).toBe(2026); expect(currentSeason('2026-09-01')).toBe(2026);
  });
  it('liftkort 6 %, uthyrning och skidskola 25 %', () => {
    const r = skiDay({ lift: 106000, rental: 25000, school: 12500, bank: 1930 }); expect(r.vat6).toBe(6000); expect(r.vat25).toBe(7500); expect(sum(r.lines)).toBe(0);
    const p = passLines(318000, 1930); expect(p.net).toBe(300000); expect(sum(p.lines)).toBe(0);
    expect(sum(snowLines(12500, 1930).lines)).toBe(0); expect(perDay(100000, 4)).toBe(25000); expect(perDay(1, 0)).toBe(0);
  });
});

describe('nöjespark', () => {
  it('dagskassa med tre momssatser', () => { const r = salesLines({ admission: 10600, food: 11200, merch: 12500, bank: 1930 }); expect(at(r.lines, 2631)).toBe(-600); expect(at(r.lines, 2621)).toBe(-1200); expect(at(r.lines, 2611)).toBe(-2500); expect(sum(r.lines)).toBe(0); });
  it('kalaspaket fördelas efter listpriser', () => {
    const s = partySplit(34300, 10000, 10000, 10000); expect(s.admission + s.food + s.merch).toBe(34300); expect(s.admission).toBe(10600); expect(s.food).toBe(11200);
    expect(partySplit(1000, 0, 0, 0).admission).toBe(1000);
  });
  it('årskort över tolv månader, sista månaden tar resten', () => {
    const c = cardLines(106000, 1930); expect(c.net).toBe(100000); expect(sum(c.lines)).toBe(0);
    expect(cardShare(100000, 0, 0)).toBe(8333); expect(cardShare(100000, 8333 * 11, 11)).toBe(8337);
    expect(monthIndex('2026-11', '2027-02')).toBe(3); expect(monthIndex('2026-11', '2026-10')).toBe(-1);
  });
});

describe('media', () => {
  it('moms beroende på var annonsören finns', () => {
    expect(adLines('se', 100000).vat).toBe(25000); const eu = adLines('eu', 100000); expect(eu.vat).toBe(0); expect(at(eu.lines, 3308)).toBe(-100000);
    expect(at(adLines('world', 100000).lines, 3305)).toBe(-100000); expect(sum(adLines('se', 100000).lines)).toBe(0);
  });
  it('sponsring förutbetald till publicering', () => { const s = sponsorLines('se', 50000); expect(at(s.lines, 2484)).toBe(-50000); expect(sum(s.lines)).toBe(0); expect(sum(publishLines(50000))).toBe(0); });
  it('arvode och EU-momsnummer', () => {
    expect(feeLines(10000, true, 1930).vat).toBe(2500); expect(feeLines(10000, false, 1930).lines.length).toBe(2);
    expect(validEuVat('DE123456789')).toBe(true); expect(validEuVat('SE556677889901')).toBe(false); expect(validEuVat('xx')).toBe(false);
  });
});

describe('återvinning', () => {
  it('vikt och belopp', () => { expect(parseKg('1 234,5')).toBe(1234.5); expect(parseKg('0')).toBeNull(); expect(amountOf(123.45, 4500)).toBe(555525); });
  it('köp från företag med omvänd moms, från privatperson utan', () => {
    const c = purchaseLines('company', 100000, 1930); expect(c.vat).toBe(25000); expect(at(c.lines, 2647)).toBe(25000); expect(at(c.lines, 2614)).toBe(-25000); expect(at(c.lines, 1930)).toBe(-100000); expect(sum(c.lines)).toBe(0);
    const p = purchaseLines('private', 100000, 1930); expect(p.vat).toBe(0); expect(sum(p.lines)).toBe(0);
    expect(sum(saleLines(50000))).toBe(0);
  });
  it('marginal per sort', () => { const m = margin({ boughtKg: 100, boughtNet: 500000, soldKg: 40, soldNet: 300000 }); expect(m.cost).toBe(200000); expect(m.margin).toBe(100000); expect(m.stockKg).toBe(60); });
});
