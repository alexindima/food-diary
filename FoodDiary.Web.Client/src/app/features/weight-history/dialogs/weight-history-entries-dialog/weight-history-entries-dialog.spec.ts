import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, type Mock, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { calendarDate } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import type { WeightEntry } from '../../../../shared/models/weight-entry.data';
import { WeightHistoryFacade } from '../../lib/weight-history.facade';
import { WeightHistoryEntriesDialogComponent } from './weight-history-entries-dialog';

const FIXTURE_YEAR = 2026;
const FIXTURE_APRIL_INDEX = 3;
const FIXTURE_NOON_HOUR = 12;
const FIXTURE_REFERENCE_MEASUREMENT = 80;
const FIXTURE_PREVIOUS_MEASUREMENT = 82;
const FIXTURE_NEGATIVE_2 = -2;
const entry = (id: string, date: string, value: number): WeightEntry => ({
    revision: 'original-revision',
    id: entityId<'weight-entry'>(id),
    userId: entityId<'user'>('u'),
    date: calendarDate(date),
    weightKg: value,
});
function setup(entries: WeightEntry[]): {
    fixture: ComponentFixture<WeightHistoryEntriesDialogComponent>;
    component: WeightHistoryEntriesDialogComponent;
    close: Mock;
} {
    const close = vi.fn();
    TestBed.configureTestingModule({
        imports: [WeightHistoryEntriesDialogComponent],
        providers: [
            provideTranslateTesting(),
            { provide: WeightHistoryFacade, useValue: { getEntryHistoryPage: vi.fn().mockReturnValue(of(entries)) } },
            { provide: FD_UI_DIALOG_DATA, useValue: { entries, currentWeight: 80, desiredWeightKg: 75 } },
            { provide: FdUiDialogRef, useValue: { close } },
        ],
    });
    const fixture = TestBed.createComponent(WeightHistoryEntriesDialogComponent);
    fixture.detectChanges();
    return { fixture, component: fixture.componentInstance, close };
}
afterEach(() => vi.useRealTimers());
describe('Weight all entries dialog', () => {
    it('preserves newest-first rows, calculates adjacent changes, and labels today', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(FIXTURE_YEAR, FIXTURE_APRIL_INDEX, 2, FIXTURE_NOON_HOUR));
        const { component } = setup([
            entry('new', '2026-04-02', FIXTURE_REFERENCE_MEASUREMENT),
            entry('old', '2026-04-01', FIXTURE_PREVIOUS_MEASUREMENT),
        ]);
        expect(component['items']().map(x => [x.entry.id, x.change, x.isToday])).toEqual([
            ['new', FIXTURE_NEGATIVE_2, true],
            ['old', null, false],
        ]);
    });
    it.each(['edit', 'remove'] as const)('returns selected entry for %s', action => {
        const value = entry('one', '2026-04-01', FIXTURE_REFERENCE_MEASUREMENT);
        const { fixture, close } = setup([value]);
        const root = fixture.nativeElement as HTMLElement;
        root.querySelector<HTMLButtonElement>(`button[aria-label="WEIGHT_HISTORY.${action === 'edit' ? 'EDIT' : 'DELETE'}"]`)?.click();
        expect(close).toHaveBeenCalledWith({ action, entry: value });
    });
    it('handles an empty list', () => {
        expect(setup([]).component['items']()).toEqual([]);
    });
});

describe('Weight measurement change semantics', () => {
    it('distinguishes an unchanged measurement from missing comparison and makes the hint keyboard reachable', () => {
        const { fixture } = setup([
            entry('new', '2026-04-02', FIXTURE_REFERENCE_MEASUREMENT),
            entry('old', '2026-04-01', FIXTURE_REFERENCE_MEASUREMENT),
        ]);
        const root = fixture.nativeElement as HTMLElement;
        const changes = root.querySelectorAll<HTMLElement>('.weight-history-page__entry-change');
        const unchanged = requiredItem(changes, 0);
        const initial = requiredItem(changes, 1);
        expect(unchanged.textContent.trim()).toMatch(/^0\s/);
        expect(unchanged.textContent).not.toContain('\u2014');
        expect(unchanged.getAttribute('tabindex')).toBe('0');
        expect(initial.textContent.trim()).toBe('\u2014');
        expect(initial.hasAttribute('tabindex')).toBe(false);
    });
});
