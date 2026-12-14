import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { describe, expect, it } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { StatisticsOverviewCardComponent } from './statistics-overview-card';

const COMPARISON_ROW_COUNT = 5;
const COMPARISON_COLUMN_COUNT = 3;
const FULLY_RECORDED_WEEK_DAYS = 7;

describe('StatisticsOverviewCardComponent', () => {
    it.each([1, 2, FULLY_RECORDED_WEEK_DAYS])('shows averages, goals and diary coverage for %s recorded days', async trackedDays => {
        await TestBed.configureTestingModule({
            imports: [StatisticsOverviewCardComponent],
            providers: [provideTranslateTesting()],
        }).compileComponents();
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', {
            GENERAL: { UNITS: { KCAL: 'kcal', G: 'g' } },
            STATISTICS: {
                DASHBOARD: {
                    OVERVIEW: {
                        TITLE: 'Nutrition overview',
                        SUMMARY_HINT:
                            'Averages use days with entries ({{current}} of {{total}}); entries may be incomplete. Current base goals from your profile are shown, without weekday-specific settings.',
                    },
                    BALANCE: { NO_GOAL: 'Not set' },
                },
            },
        });
        translate.use('en');
        const fixture = TestBed.createComponent(StatisticsOverviewCardComponent);
        fixture.componentRef.setInput('data', {
            daysWithinGoal: 0,
            trackedDays,
            periodDays: 7,
            averageCalories: 485,
            calorieGoal: 2000,
            calorieChangePercent: -76,
            nutrients: [
                { key: 'protein', current: 180, goal: 150 },
                { key: 'fat', current: 2.8, goal: 65 },
                { key: 'carbs', current: 111.5, goal: 200 },
                { key: 'fiber', current: 14, goal: 0 },
            ],
        });
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        const rows = root.querySelectorAll<HTMLTableRowElement>('tbody tr');

        expect(rows).toHaveLength(COMPARISON_ROW_COUNT);
        expect(root.querySelectorAll('thead th[scope="col"]')).toHaveLength(COMPARISON_COLUMN_COUNT);
        const calories = requiredItem(rows, 0);
        const protein = requiredItem(rows, 1);
        const lastRow = requiredItem(rows, COMPARISON_ROW_COUNT - 1);
        expect(requiredItem(calories.cells, 1).textContent.trim()).toBe('485 kcal');
        expect(requiredItem(calories.cells, 2).textContent.trim()).toBe('2,000 kcal');
        expect(requiredItem(protein.cells, 1).textContent.trim()).toBe('180 g');
        expect(requiredItem(protein.cells, 2).textContent.trim()).toBe('150 g');
        expect(requiredItem(lastRow.cells, 2).textContent.trim()).toBe('Not set');
        expect(root.textContent).toContain('Nutrition overview');
        expect(root.textContent).toContain(
            `Averages use days with entries (${trackedDays} of 7); entries may be incomplete. Current base goals from your profile are shown, without weekday-specific settings.`,
        );
        expect(root.querySelector('[role="progressbar"]')).toBeNull();

        translate.use('ru');
        fixture.detectChanges();
        expect(root.textContent).toContain('2,8');
    });
});
