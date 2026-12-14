import { describe, expect, it } from 'vitest';

import { reportingPeriodStart } from './reporting-period';
describe('reporting periods', () => {
    it.each([
        ['week', '2026-03-31', '2026-03-25'],
        ['month', '2026-03-31', '2026-02-28'],
        ['month', '2024-03-31', '2024-02-29'],
        ['quarter', '2026-05-31', '2026-02-28'],
        ['halfYear', '2026-08-31', '2026-02-28'],
        ['year', '2024-02-29', '2023-03-01'],
        ['year', '2025-02-28', '2024-02-29'],
    ] as const)('computes %s ending on %s in local calendar dates', (period, end, start) => {
        const last = new Date(`${end}T12:00:00`);
        expect(reportingPeriodStart(period, last)).toEqual(new Date(`${start}T12:00:00`));
        expect(last).toEqual(new Date(`${end}T12:00:00`));
    });
});
