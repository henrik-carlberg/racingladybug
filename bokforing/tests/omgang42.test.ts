import { describe, expect, it } from 'vitest';
import { compute, headroom, project, quarterEnds, status } from '@/lib/covenants';

describe('Lånevillkor och kovenanter', () => {
  it('nyckeltal ur saldon', () => {
    const bal = new Map([[1930, 20000000], [1220, 80000000], [2081, -5000000], [2099, -25000000], [2350, -60000000], [2440, -10000000]]);
    const res = new Map([[3001, -100000000], [5010, 70000000], [7832, 5000000], [8410, 2500000]]);
    expect(compute(bal, res)).toEqual({ equity_ratio: 30, net_debt_ebitda: 1.33, interest_cover: 10, min_cash: 20000000 });
    expect(compute(new Map(), new Map())).toEqual({ equity_ratio: null, net_debt_ebitda: null, interest_cover: null, min_cash: 0 });
  });
  it('marginal, status och trend', () => {
    expect(headroom('equity_ratio', 30, 25)).toBe(20);
    expect(headroom('net_debt_ebitda', 3, 2.5)).toBe(-20);
    expect(status('equity_ratio', 26, 25, null)).toBe('warning');
    expect(status('equity_ratio', 40, 25, 20)).toBe('warning');
    expect(status('equity_ratio', 40, 25, 35)).toBe('ok');
    expect(status('net_debt_ebitda', 3, 2.5, null)).toBe('breach');
    expect(status('interest_cover', null, 3, null)).toBe('unknown');
    expect(project([40, 35, 30, 25])).toBe(20);
    expect(project([null, 10])).toBe(10);
    expect(quarterEnds('2026-12-01')).toEqual(['2025-12-31', '2026-03-31', '2026-06-30', '2026-09-30']);
  });
});
