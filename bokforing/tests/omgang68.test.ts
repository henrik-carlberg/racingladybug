import { describe, expect, it } from 'vitest';
import * as coffee from '@/lib/coffee';
import * as grave from '@/lib/grave-care';
import * as dairy from '@/lib/dairy';
import * as guard from '@/lib/security-guard';
import * as tow from '@/lib/towing';

const sum = (l: { amount: number }[]) => l.reduce((s, x) => s + x.amount, 0);
const acc = (l: { account: number; amount: number }[], a: number) => l.filter((x) => x.account === a).reduce((s, x) => s + x.amount, 0);

describe('kafferosteri', () => {
  it('EU-förvärv redovisar och drar av 12 % moms, svenskt inköp har ingående moms', () => {
    const eu = coffee.purchaseLines('eu', 1000000, 1930);
    expect(sum(eu.lines)).toBe(0); expect(acc(eu.lines, 2645)).toBe(120000); expect(acc(eu.lines, 2624)).toBe(-120000); expect(acc(eu.lines, 4516)).toBe(1000000); expect(acc(eu.lines, 1930)).toBe(-1000000);
    const se = coffee.purchaseLines('se', 1000000, 1930);
    expect(sum(se.lines)).toBe(0); expect(acc(se.lines, 2641)).toBe(120000); expect(acc(se.lines, 1930)).toBe(-1120000);
  });
  it('svinn, kostnad per rostat kilo och hur länge lagret räcker', () => {
    expect(coffee.lossPct(100, 84)).toBe(16);
    expect(coffee.costPerRoasted(1000000, 100, 42, 50)).toBe(Math.round(10000 * 50 / 42));
    expect(coffee.coverDays(20, 60)).toBe(10); expect(coffee.coverDays(20, 0)).toBeNull();
    const s = coffee.saleLines(50000); expect(sum(s.lines)).toBe(0); expect(acc(s.lines, 2621)).toBe(-6000);
  });
});

describe('gravskötsel', () => {
  it('avtalsår och belopp per år där sista året tar resten', () => {
    expect(grave.monthsElapsed('2026-05-01', 10, '2026-12-31')).toBe(7);
    expect(grave.monthsElapsed('2026-01-31', 1, '2026-02-28')).toBe(1);
    expect(grave.monthsElapsed('2010-01-01', 5, '2026-01-01')).toBe(60);
    expect(grave.cumulative(100000, 3, 12)).toBe(33333); expect(grave.cumulative(100000, 3, 36)).toBe(100000);
    expect(grave.addYears('2024-02-29', 1)).toBe('2025-02-28'); expect(grave.addMonths('2026-12-15', 1)).toBe('2027-01-15');
  });
  it('förskottet blir förutbetald intäkt och planteringar har 25 % moms', () => {
    const p = grave.paymentLines(500000, 1930); expect(sum(p.lines)).toBe(0); expect(p.net).toBe(400000); expect(acc(p.lines, 2491)).toBe(-400000);
    expect(acc(grave.recognitionLines(80000), 3197)).toBe(-80000);
    const pl = grave.plantingLines(62500); expect(sum(pl.lines)).toBe(0); expect(acc(pl.lines, 2611)).toBe(-12500);
  });
});

describe('gårdsmejeri', () => {
  it('lagervärdet förs över i takt med försäljningen och sista försäljningen tar resten', () => {
    const a = dairy.costShare(100000, 30, 0, 10), b = dairy.costShare(100000, 30, 10, 10), c = dairy.costShare(100000, 30, 20, 10);
    expect(a + b + c).toBe(100000);
    const s = dairy.saleLines(200000, a); expect(sum(s.lines)).toBe(0); expect(acc(s.lines, 1451)).toBe(-a); expect(acc(s.lines, 2621)).toBe(-24000);
    expect(dairy.readyOn('2026-01-01', 90)).toBe('2026-04-01');
    expect(sum(dairy.milkLines(100000, 1930).lines)).toBe(0);
  });
});

describe('bevakning', () => {
  it('OB-tillägg, moms och godkännande', () => {
    expect(guard.guardingNet(8, 4, 50000, 50)).toBe(500000);
    const r = guard.invoiceLines(3200, 500000); expect(sum(r.lines)).toBe(0); expect(r.gross).toBe(625000);
    expect(guard.authorizedOn('2026-06-30', '2026-06-30')).toBe(true); expect(guard.authorizedOn('2026-06-30', '2026-07-01')).toBe(false);
    expect(guard.parseHours('7,5')).toBe(7.5); expect(guard.parseHours('25')).toBeNull();
  });
});

describe('bärgning', () => {
  it('självrisken hos ägaren och resten som fordran på bolaget', () => {
    const net = tow.towingNet(40, 2500, 1.5, 80000); expect(net).toBe(220000);
    const r = tow.jobLines(net, true, 150000); expect(sum(r.lines)).toBe(0); expect(r.customer).toBe(150000); expect(r.insurer).toBe(275000 - 150000); expect(acc(r.lines, 1516)).toBe(125000);
    const own = tow.jobLines(net, false, 0); expect(own.customer).toBe(275000); expect(own.insurer).toBe(0);
    const big = tow.jobLines(net, true, 999999); expect(big.customer).toBe(275000);
  });
  it('uppställning per dygn med 25 % moms', () => {
    expect(tow.storageDays('2026-01-01', '2026-01-11')).toBe(10);
    const s = tow.storageLines(10, 15000, 1930); expect(sum(s.lines)).toBe(0); expect(s.gross).toBe(150000); expect(acc(s.lines, 2611)).toBe(-30000);
    expect(sum(tow.insurerPaidLines(5000, 1930))).toBe(0);
  });
});
