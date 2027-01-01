import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { MeasurementSystemService } from '../../../../shared/measurements/measurement-system.service';
import { buildWhtViewModel } from '../../lib/waist-history-wht.mapper';
import { WaistHistoryOverviewCardComponent } from './waist-history-overview-card';

const HEIGHT = 169;
const WAIST = 82.1;
const TARGET = 75;
const START = 88;
const METRIC_COUNT = 3;

function setup({
    waist = WAIST,
    height = HEIGHT,
    target = TARGET,
    start = START,
    loading = false,
}: {
    waist?: number | null;
    height?: number | null;
    target?: number | null;
    start?: number | null;
    loading?: boolean;
} = {}): { fixture: ComponentFixture<WaistHistoryOverviewCardComponent>; root: HTMLElement } {
    TestBed.configureTestingModule({ imports: [WaistHistoryOverviewCardComponent], providers: [provideTranslateTesting()] });
    const fixture = TestBed.createComponent(WaistHistoryOverviewCardComponent);
    for (const [key, value] of Object.entries({
        loading: loading ? 'initial' : 'idle',
        currentWaist: waist,
        currentWaistDate: waist === null ? null : '2026-12-22T23:50:00Z',
        desiredWaistCm: target,
        startWaistCm: start,
        heightCm: height,
        wht: buildWhtViewModel(height, waist),
    })) {
        fixture.componentRef.setInput(key, value);
    }
    fixture.detectChanges();
    return { fixture, root: fixture.nativeElement as HTMLElement };
}

describe('Waist history overview', () => {
    it('reserves all three metrics without actions during initial loading', () => {
        const { root, fixture } = setup({ loading: true });
        expect(root.querySelectorAll('.overview__metric')).toHaveLength(METRIC_COUNT);
        expect(root.querySelector('fd-skeleton')).toBeInstanceOf(HTMLElement);
        expect(root.querySelector('button')).toBeNull();
        fixture.componentRef.setInput('loading', 'idle');
        fixture.detectChanges();
        expect(root.querySelectorAll('.overview__metric')).toHaveLength(METRIC_COUNT);
        expect(root.querySelector('fd-skeleton')).toBeNull();
        expect(root.textContent).toContain('22 December 2026');
    });

    it('shows the same ratio after switching to inches and keeps the latest measurement day', async () => {
        const { root, fixture } = setup();
        expect(root.textContent).toContain('82.1 GENERAL.UNITS.CM');
        expect(root.textContent).toContain('0.49');
        await firstValueFrom(TestBed.inject(TranslateService).use('ru'));
        TestBed.inject(MeasurementSystemService).setSystem('imperial');
        fixture.detectChanges();
        expect(root.textContent).toContain('22 декабря 2026');
        expect(root.textContent).toContain('32,32 GENERAL.UNITS.IN');
        expect(root.textContent).toContain('29,53 GENERAL.UNITS.IN');
        expect(root.textContent).toContain('2,8 GENERAL.UNITS.IN');
        expect(root.textContent).toContain('GENERAL.UNITS.FT');
        expect(root.textContent).toContain('0,49');
    });

    it.each([null, TARGET])('allows configuring a waist goal with target %s', target => {
        const { root, fixture } = setup({ target });
        const open = vi.fn();
        fixture.componentInstance.configureGoal.subscribe(open);
        const button = root.querySelector<HTMLButtonElement>('[data-tour-id="waist-history-goal"] button');
        expect(button).toBeInstanceOf(HTMLButtonElement);
        button?.click();
        expect(open).toHaveBeenCalledOnce();
    });

    it.each([
        { start: 70, waist: 74, target: 79, expected: '5 GENERAL.UNITS.CM' },
        { start: 80, waist: 82, target: 70, expected: '12 GENERAL.UNITS.CM' },
        { start: 80, waist: 75, target: 78, expected: 'WAIST_HISTORY.GOAL_REACHED' },
        { start: 70, waist: 83, target: 80, expected: 'WAIST_HISTORY.GOAL_REACHED' },
        { start: 75, waist: 72, target: 75, expected: '3 GENERAL.UNITS.CM' },
        { start: null, waist: 72, target: 75, expected: '3 GENERAL.UNITS.CM' },
    ])('respects the goal direction for $start → $waist with target $target', ({ start, waist, target, expected }) => {
        const { root } = setup({ start, waist, target });
        expect(root.querySelector('.overview__progress')?.textContent).toContain(expected);
    });

    it('does not report a goal as reached before rounding to the selected unit', () => {
        const { root, fixture } = setup({ waist: 75.01 });
        TestBed.inject(MeasurementSystemService).setSystem('imperial');
        fixture.detectChanges();
        expect(root.querySelector('.overview__progress')?.textContent).toContain('<0.01 GENERAL.UNITS.IN');
    });
});

describe('Waist-to-height ratio details', () => {
    it.each([
        { height: HEIGHT, waist: WAIST, details: ['WHT_STATUS.NORMAL', 'WHT_NOTE', 'WHT_STATUS_DESC.NORMAL'] },
        { height: null, waist: WAIST, details: ['WHT_NO_DATA'] },
        { height: HEIGHT, waist: null, details: ['WHT_NO_DATA'] },
    ])('opens an accessible hint for height $height and waist $waist', async ({ height, waist, details }) => {
        const { root, fixture } = setup({ height, waist });
        const button = root.querySelector<HTMLButtonElement>('.overview__metric:last-child button');
        if (button === null) {
            throw new Error('Expected a waist-to-height ratio hint button');
        }
        expect(button.getAttribute('aria-label')).toContain('WAIST_HISTORY.WHT_CARD_TITLE');
        button.click();
        await fixture.whenStable();
        const hint = root.ownerDocument.getElementById(button.getAttribute('aria-describedby') ?? '');
        expect(hint?.getAttribute('role')).toBe('tooltip');
        for (const key of details) {
            expect(hint?.textContent).toContain(`WAIST_HISTORY.${key}`);
        }
        if (waist === null) {
            expect(root.querySelector('.overview__progress')).toBeNull();
            expect(root.textContent).toContain('WAIST_HISTORY.NO_MEASUREMENTS');
        }
    });
});
