import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { MeasurementSystemService } from '../../../../shared/measurements/measurement-system.service';
import { buildBmiViewModel } from '../../lib/weight-history-bmi.mapper';
import { WeightHistoryOverviewCardComponent } from './weight-history-overview-card';

const HEIGHT = 169;
const WEIGHT = 75;
const TARGET = 72;
const START = 78;
const METRIC_COUNT = 3;

function setup({
    weight = WEIGHT,
    goal = TARGET,
    start = START,
    loading = false,
}: {
    weight?: number | null;
    goal?: number | null;
    start?: number | null;
    loading?: boolean;
} = {}): { fixture: ComponentFixture<WeightHistoryOverviewCardComponent>; root: HTMLElement } {
    TestBed.configureTestingModule({ imports: [WeightHistoryOverviewCardComponent], providers: [provideTranslateTesting()] });
    const fixture = TestBed.createComponent(WeightHistoryOverviewCardComponent);
    for (const [key, value] of Object.entries({
        loading: loading ? 'initial' : 'idle',
        currentWeight: weight,
        currentWeightDate: weight === null ? null : '2026-12-22T23:50:00Z',
        desiredWeightKg: goal,
        startWeightKg: start,
        heightCm: HEIGHT,
        bmi: buildBmiViewModel(HEIGHT, weight),
    })) {
        fixture.componentRef.setInput(key, value);
    }
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    return { fixture, root };
}

describe('Weight history overview', () => {
    it('keeps the three metrics in place without interactive controls during initial loading', () => {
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

    it('reacts to language and unit changes without shifting the calendar date or changing BMI', async () => {
        const { root, fixture } = setup();
        const language = TestBed.inject(TranslateService);
        await firstValueFrom(language.use('ru'));
        TestBed.inject(MeasurementSystemService).setSystem('imperial');
        fixture.detectChanges();
        expect(root.textContent).toContain('22 декабря 2026');
        expect(root.textContent).toContain('165,35');
        expect(root.textContent).toContain('158,73');
        expect(root.textContent).toContain('6,61');
        expect(root.textContent).toContain('GENERAL.UNITS.LB');
        expect(root.textContent).toContain('GENERAL.UNITS.FT');
        expect(root.textContent).toContain('GENERAL.UNITS.IN');
        expect(root.textContent).toContain('26,3');
    });

    it.each([
        { start: 70, weight: 75, goal: 80, expected: '5 GENERAL.UNITS.KG' },
        { start: 80, weight: 82, goal: 70, expected: '12 GENERAL.UNITS.KG' },
        { start: 80, weight: 75, goal: 78, expected: 'WEIGHT_HISTORY.GOAL_REACHED' },
        { start: 70, weight: 83, goal: 80, expected: 'WEIGHT_HISTORY.GOAL_REACHED' },
        { start: 75, weight: 72, goal: 75, expected: '3 GENERAL.UNITS.KG' },
        { start: null, weight: 72, goal: 75, expected: '3 GENERAL.UNITS.KG' },
    ])('shows remaining weight for $start → $weight with target $goal', ({ start, weight, goal, expected }) => {
        const { root } = setup({ start, weight, goal });
        expect(root.querySelector('.overview__progress')?.textContent).toContain(expected);
    });

    it('does not claim a goal is reached or show a BMI without a measurement', () => {
        const { root } = setup({ weight: null });
        expect(root.textContent).toContain('WEIGHT_HISTORY.NO_MEASUREMENTS');
        expect(root.querySelector('.overview__progress')).toBeNull();
        expect(root.querySelector('.overview__metric:last-child .overview__value')?.textContent).toContain('—');
    });

    it.each([null, TARGET])('opens the goal editor from the goal metric for target %s', goal => {
        const { root, fixture } = setup({ goal });
        const open = vi.fn();
        fixture.componentInstance.configureGoal.subscribe(open);
        const button = root.querySelector<HTMLButtonElement>('[data-tour-id="weight-history-goal"] button');
        expect(button).toBeInstanceOf(HTMLButtonElement);
        button?.click();
        expect(open).toHaveBeenCalledOnce();
    });
});
