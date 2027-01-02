import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { MeasurementSystemService } from '../../../../shared/measurements/measurement-system.service';
import { calendarDate } from '../../../../shared/models/semantics/date-value';
import { WeeklyReviewDialogComponent, type WeeklyReviewDialogData } from './weekly-review-dialog';

const EXPECTED_INSIGHT_COUNT = 3;
const EXPECTED_METRIC_COUNT = 4;
const SAVED_GOAL: NonNullable<WeeklyReviewDialogData['goal']> = {
    id: 'goal-1',
    weekStart: calendarDate('2026-10-05'),
    type: 'DiaryLogging',
    targetDays: 3,
    progressDays: 2,
    isCompleted: false,
    reminderEnabled: false,
    reminderTime: null,
    timeZoneOffsetMinutes: null,
};

function makeDialogData(): WeeklyReviewDialogData {
    return {
        goal: SAVED_GOAL,
        review: {
            daysLogged: 2,
            hasEnoughData: false,
            summaryKey: 'WEEKLY_CHECK_IN.SUMMARY.LIMITED',
            focusTitleKey: 'WEEKLY_CHECK_IN.FOCUS.LOGGING_TITLE',
            focusDescriptionKey: 'WEEKLY_CHECK_IN.FOCUS.LOGGING_DESCRIPTION',
            focusTarget: 5,
            insights: [
                { key: 'hydration', icon: 'water_drop', tone: 'positive', labelKey: 'WEEKLY_CHECK_IN.INSIGHTS.HYDRATION_IMPROVED' },
                { key: 'protein', icon: 'fitness_center', tone: 'attention', labelKey: 'WEEKLY_CHECK_IN.INSIGHTS.PROTEIN_LOW' },
                { key: 'logging', icon: 'event_available', tone: 'info', labelKey: 'WEEKLY_CHECK_IN.INSIGHTS.LOGGING_PROGRESS_FEW' },
            ],
        },
        week: {
            totalCalories: 1086,
            avgDailyCalories: 543,
            avgProteins: 20.2,
            avgFats: 18,
            avgCarbs: 64,
            mealsLogged: 4,
            daysLogged: 2,
            weightStart: null,
            weightEnd: 71,
            waistStart: 82,
            waistEnd: 81,
            totalHydrationMl: 3000,
            avgDailyHydrationMl: 1500,
        },
    };
}

function expectMeasurements(root: HTMLElement, fixture: ComponentFixture<WeeklyReviewDialogComponent>): void {
    const changes = root.querySelectorAll('.changes dd');
    expect(changes.item(0).textContent.trim().startsWith('—')).toBe(true);
    expect(changes.item(1).textContent).toContain('GENERAL.UNITS.CM');
    const measurements = TestBed.inject(MeasurementSystemService);
    measurements.setSystem('imperial');
    fixture.detectChanges();
    expect(changes.item(1).textContent).toContain('GENERAL.UNITS.IN');
    expect(changes.item(1).textContent).toContain('0.4');
    measurements.setSystem('metric');
}

describe('WeeklyReviewDialogComponent', () => {
    it('renders every insight and the selected week metrics', async () => {
        const data = makeDialogData();
        await TestBed.configureTestingModule({
            imports: [WeeklyReviewDialogComponent],
            providers: [
                provideTranslateTesting(),
                { provide: FD_UI_DIALOG_DATA, useValue: data },
                { provide: FdUiDialogRef, useValue: { close: vi.fn() } },
            ],
        }).compileComponents();
        const fixture = TestBed.createComponent(WeeklyReviewDialogComponent);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;

        expect(root.querySelectorAll('.weekly-review-dialog__insight')).toHaveLength(EXPECTED_INSIGHT_COUNT);
        expect(root.querySelectorAll('.weekly-review-dialog__metric.fd-ui-card-surface')).toHaveLength(EXPECTED_METRIC_COUNT);
        expect(root.querySelector('section.weekly-review-dialog__focus.fd-ui-card-surface')).toBeInstanceOf(HTMLElement);
        expect(root.textContent).toContain('WEEKLY_CHECK_IN.GOAL.ACTIVE_TITLE_THREE');
        expect(root.textContent).not.toContain('WEEKLY_CHECK_IN.FOCUS.LOGGING_DESCRIPTION');
        expectMeasurements(root, fixture);
        expect(root.textContent).toContain('543');
        expect(root.textContent).toContain('1,500');

        const translateService = TestBed.inject(TranslateService);
        translateService.use('ru');
        fixture.detectChanges();
        expect(root.textContent).toContain('20,2');
        expect(root.textContent).toContain('1\u00A0500');
        expect(root.textContent).not.toContain('20.2');
        translateService.use('en');
        fixture.detectChanges();
        expect(root.textContent).toContain('20.2');
        expect(root.textContent).toContain('1,500');

        data.review.daysLogged = 0;
        data.week.daysLogged = 0;
        data.week.avgDailyCalories = 0;
        data.week.avgProteins = 0;
        fixture.destroy();
        const metrics = (): string[] => {
            const rendered = TestBed.createComponent(WeeklyReviewDialogComponent);
            rendered.detectChanges();
            const element = rendered.nativeElement as HTMLElement;
            const values = Array.from(element.querySelectorAll('.weekly-review-dialog__metric strong'), node => node.textContent.trim());
            rendered.destroy();
            return values;
        };
        expect(metrics().slice(1)).toEqual(['— GENERAL.UNITS.KCAL', '— GENERAL.UNITS.G', '1,500 GENERAL.UNITS.ML']);

        data.week.totalHydrationMl = 0;
        data.week.avgDailyHydrationMl = 0;
        expect(metrics().slice(1)).toEqual(['— GENERAL.UNITS.KCAL', '— GENERAL.UNITS.G', '— GENERAL.UNITS.ML']);

        data.review.daysLogged = 1;
        expect(metrics().slice(1)).toEqual(['0 GENERAL.UNITS.KCAL', '0 GENERAL.UNITS.G', '— GENERAL.UNITS.ML']);
    });
});
