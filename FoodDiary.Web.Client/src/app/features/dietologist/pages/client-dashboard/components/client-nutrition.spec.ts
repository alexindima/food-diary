import { type ComponentRef, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { nutritionMealFixture, nutritionSnapshotFixture } from '../../../../../../testing/nutrition-details.fixtures';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { DEFAULT_DIETOLOGIST_PERMISSIONS } from '../../../../../shared/models/dietologist.data';
import { ViewportService } from '../../../../../shared/platform/viewport.service';
import { createClient } from '../../clients/dietologist-clients-lib/dietologist-clients.test-data';
import { nutritionDays, nutritionWeek } from '../client-dashboard-lib/client-nutrition-days';
import { ClientDashboardMealsCardComponent } from './client-dashboard-meals-card';
import { ClientDashboardSummaryCardComponent } from './client-dashboard-summary-card';

const start = '2026-10-22';
const end = '2026-10-28';
const client = createClient({ permissions: DEFAULT_DIETOLOGIST_PERMISSIONS, timeZoneId: 'Asia/Tokyo' });
const meal = nutritionMealFixture({
    id: 'breakfast',
    date: '2026-10-27T23:35:00Z',
    items: [{ id: 'rice', mealId: 'breakfast', amount: 75, productId: 'p1', productName: 'Rice' }],
});
const snapshot = nutritionSnapshotFixture([meal], {
    weeklyCalories: [
        { date: '2026-10-21T15:00:00Z', calendarDate: start, calories: 0, hasMeals: true },
        { date: '2026-10-23', calories: 0, hasMeals: false },
        { date: end, calories: 200, hasMeals: true },
    ],
    weight: { latest: { weightKg: 74, date: end }, previous: null, desiredWeightKg: null },
    waist: { latest: { circumferenceCm: 83, date: end }, previous: null, desiredWaistCm: null },
});
const mobile = signal(false);

function button(root: HTMLElement, selector: string): HTMLButtonElement {
    const element = root.querySelector(selector);
    if (!(element instanceof HTMLButtonElement)) {
        throw new Error(`Missing button ${selector}`);
    }
    return element;
}

beforeEach(() => {
    mobile.set(false);
    TestBed.configureTestingModule({
        providers: [...provideTranslateTesting(), { provide: ViewportService, useValue: { isMobile: mobile } }],
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', {
        DIETOLOGIST_NUTRITION: { RECORDED: '{{count}} of {{total}} recorded', GOAL: 'Goal {{value}}' },
        GENERAL: { UNITS: { G: 'g', KG: 'kg', CM: 'cm' } },
    });
    translate.use('en');
});

describe('Client nutrition summary', () => {
    it('keeps the last seven calendar dates together and reaches the earlier partial week across a DST boundary', () => {
        const days = nutritionDays('2026-10-20', end, [], 'en');
        const week = nutritionWeek(days, end);
        expect(week.days[0]?.key).toBe(start);
        expect(week.previous).toBe('2026-10-21');
        expect(nutritionWeek(days, '2026-10-21').next).toBe(start);
        const periodLength = 9;
        expect(days).toHaveLength(periodLength);
        expect(days.every(day => day.hasMeals === null)).toBe(true);
    });

    it('splits the filled bar at the goal and hides the overage when goal access is revoked', () => {
        const fixture = TestBed.createComponent(ClientDashboardSummaryCardComponent);
        const ref = fixture.componentRef;
        const root = fixture.nativeElement as HTMLElement;
        ref.setInput('client', client);
        ref.setInput('dateFrom', start);
        ref.setInput('dateTo', end);
        ref.setInput('snapshot', {
            ...snapshot,
            statistics: { ...snapshot.statistics, averageProteins: 125, proteinGoal: 100, averageFats: 50, fatGoal: 50 },
        });
        fixture.detectChanges();
        const over = '.track .excess:not([hidden])';
        expect(root.querySelectorAll(over)).toHaveLength(1);
        expect(root.querySelector<HTMLElement>('.track .within')?.style.width).toBe('80%');
        expect(root.querySelector<HTMLElement>(over)?.style.width).toBe('20%');
        expect(root.querySelector('.over-goal:not([hidden])')).not.toBeNull();
        ref.setInput('client', createClient({ permissions: { ...client.permissions, shareGoals: false } }));
        fixture.detectChanges();
        expect(root.querySelector(over)).toBeNull();
        expect(root.querySelector('.over-goal:not([hidden])')).toBeNull();
        expect(root.querySelector('.track:not(.track--inactive)')).toBeNull();
    });

    it('counts a zero-calorie meal, excludes empty days and opens the exact client date from a column', () => {
        const fixture = TestBed.createComponent(ClientDashboardSummaryCardComponent);
        const ref = fixture.componentRef;
        const root = fixture.nativeElement as HTMLElement;
        ref.setInput('client', client);
        ref.setInput('dateFrom', start);
        ref.setInput('dateTo', end);
        ref.setInput('snapshot', snapshot);
        ref.setInput('goals', { dailyCalorieTarget: 1800, proteinTarget: 110, fiberTarget: 28, desiredWeightKg: 70, desiredWaistCm: 80 });
        const open = vi.fn();
        ref.instance.daySelected.subscribe(open);
        fixture.detectChanges();
        expect(root.querySelector('.average')?.textContent).toContain('100');
        expect(root.textContent).toContain('2 of 7 recorded');
        expect(root.textContent).toContain('Goal 70 kg');
        expect(root.textContent).toContain('Goal 80 cm');
        expect(root.querySelector('.nutrients')?.textContent).toContain('28');
        expect(root.querySelector('.nutrients')?.textContent).toContain('100');
        expect(root.querySelector('.nutrients')?.textContent).not.toContain('110');
        button(root, 'fd-ui-trend-chart button').click();
        expect(open).toHaveBeenCalledWith(start);

        ref.setInput(
            'client',
            createClient({ permissions: { ...client.permissions, shareMeals: false, shareGoals: false, shareWeight: false } }),
        );
        fixture.detectChanges();
        button(root, 'fd-ui-trend-chart button').click();
        expect(open).toHaveBeenCalledTimes(1);
        expect(root.textContent).not.toContain('Goal 70 kg');
        expect(root.querySelector('.nutrients')?.textContent).not.toContain('100');
        expect(root.textContent).not.toContain('74 kg');
        expect(root.textContent).toContain('83 cm');
        ref.setInput('client', createClient());
        fixture.detectChanges();
        expect(root.querySelector('fd-ui-trend-chart')).toBeNull();
        expect(root.textContent).not.toContain('83 cm');
    });
});

describe('Client diary', () => {
    it('opens the next logged day from the empty state and omits activity markers when statistics are private', () => {
        const fixture = TestBed.createComponent(ClientDashboardMealsCardComponent);
        const ref = fixture.componentRef;
        const root = fixture.nativeElement as HTMLElement;
        ref.setInput('client', client);
        ref.setInput('dateFrom', start);
        ref.setInput('dateTo', end);
        ref.setInput('selectedDay', '2026-10-23');
        ref.setInput('periodSnapshot', snapshot);
        ref.setInput('loading', true);
        fixture.detectChanges();
        expect(root.querySelector('fd-page-skeleton')).toBeInstanceOf(HTMLElement);
        expect(root.querySelector('.empty')).toBeNull();
        ref.setInput('loading', false);
        ref.setInput('snapshot', nutritionSnapshotFixture());
        fixture.detectChanges();
        const selected = vi.fn();
        ref.instance.daySelected.subscribe(selected);
        button(root, '.empty fd-ui-button:not([hidden]) button').click();
        expect(selected).toHaveBeenCalledExactlyOnceWith(end);
        expect(root.querySelectorAll('.dot--recorded')).toHaveLength(2);
        ref.setInput('client', createClient());
        fixture.detectChanges();
        expect(root.querySelector('.dot:not([hidden])')).toBeNull();
        expect(root.querySelector('.empty fd-ui-button:not([hidden])')).toBeNull();
    });

    it('opens inline only on selection and routes the action to that exact meal or its discussion', () => {
        mobile.set(true);
        const fixture = TestBed.createComponent(ClientDashboardMealsCardComponent);
        const ref = fixture.componentRef;
        const root = fixture.nativeElement as HTMLElement;
        ref.setInput('client', client);
        ref.setInput('dateFrom', start);
        ref.setInput('dateTo', end);
        ref.setInput('selectedDay', end);
        ref.setInput('periodSnapshot', snapshot);
        ref.setInput('snapshot', snapshot);
        const recommend = vi.fn();
        const back = vi.fn();
        ref.instance.mealSelected.subscribe(id => {
            ref.setInput('selectedMealId', id);
        });
        ref.instance.recommend.subscribe(recommend);
        ref.instance.returnRequested.subscribe(back);
        fixture.detectChanges();

        expect(root.querySelector('fd-client-diary-meal-detail')).toBeNull();
        const row = button(root, 'article button.meal');
        expect(row.textContent).toContain('08:35');
        row.click();
        fixture.detectChanges();
        expect(root.querySelector('article .ingredient')?.textContent).toContain('75 g');
        button(root, 'article fd-client-diary-meal-detail button').click();
        expect(recommend).toHaveBeenCalledWith('breakfast');
        ref.setInput('returnLabel', 'Return to discussion');
        fixture.detectChanges();
        button(root, 'article fd-client-diary-meal-detail button').click();
        expect(back).toHaveBeenCalledOnce();
        expect(recommend).toHaveBeenCalledOnce();
        row.click();
        fixture.detectChanges();
        expect(root.querySelector('fd-client-diary-meal-detail')).toBeNull();

        ref.setInput('client', createClient({ permissions: { ...client.permissions, shareProfile: false } }));
        fixture.detectChanges();
        expect(row.textContent).not.toContain('08:35');
        ref.setInput('client', createClient({ permissions: { ...client.permissions, shareMeals: false } }));
        fixture.detectChanges();
        expect(root.textContent).not.toContain('Rice');
    });
});

describe('Diary snapshots', () => {
    function setupDiary(): {
        fixture: ComponentFixture<ClientDashboardMealsCardComponent>;
        ref: ComponentRef<ClientDashboardMealsCardComponent>;
        root: HTMLElement;
    } {
        const fixture = TestBed.createComponent(ClientDashboardMealsCardComponent);
        const ref = fixture.componentRef;
        ref.setInput('client', client);
        ref.setInput('dateFrom', start);
        ref.setInput('dateTo', end);
        ref.setInput('selectedDay', end);
        return { fixture, ref, root: fixture.nativeElement as HTMLElement };
    }
    it('keeps an unavailable day empty until a snapshot arrives and honors an explicit missing daily target', () => {
        const { fixture, ref, root } = setupDiary();
        ref.setInput('selectedDay', '2026-10-30');
        fixture.detectChanges();
        expect(root.textContent).toContain('CLIENT_TASKS.UNAVAILABLE');
        expect(ref.instance['dayLabel']()).toBe('2026-10-30');
        expect(ref.instance['count']()).toBe(0);
        expect(ref.instance['hasMore']()).toBe(false);
        ref.setInput('selectedDay', end);
        ref.setInput('snapshot', { ...snapshot, dailyGoal: undefined });
        fixture.detectChanges();
        expect(ref.instance['target']()).toBeNull();
        ref.setInput('goals', { dailyCalorieTarget: 1800 });
        fixture.detectChanges();
        expect(ref.instance['target']()).toBe('1,800');
        const point = { date: end, calories: 200, hasMeals: true };
        ref.setInput('periodSnapshot', { ...snapshot, weeklyCalories: [{ ...point, calorieGoal: 1750 }] });
        fixture.detectChanges();
        expect(ref.instance['target']()).toBe('1,750');
        ref.setInput('periodSnapshot', { ...snapshot, weeklyCalories: [{ ...point, calorieGoal: null }] });
        fixture.detectChanges();
        expect(ref.instance['target']()).toBeNull();
    });
    it('keeps a missing selection pending while there are more meals and marks it unavailable at the end', () => {
        const { fixture, ref, root } = setupDiary();
        ref.setInput('selectedMealId', 'missing');
        ref.setInput('snapshot', { ...snapshot, meals: { items: [meal], total: 2 } });
        fixture.detectChanges();
        expect(root.querySelector('[role="status"]')?.hasAttribute('hidden')).toBe(true);
        ref.setInput('snapshot', snapshot);
        fixture.detectChanges();
        expect(root.querySelector('[role="status"]:not([hidden])')?.textContent).toContain('CLIENT_TASKS.UNAVAILABLE');
        expect(root.querySelector('fd-client-diary-meal-detail')).toBeNull();
    });
    it('falls back to the plate when a photo fails, and rejects a recommendation if access changed', () => {
        const { fixture, ref, root } = setupDiary();
        const recommend = vi.fn();
        ref.instance.recommend.subscribe(recommend);
        const photo = 'https://example.com/rice.jpg';
        ref.setInput('snapshot', nutritionSnapshotFixture([{ ...meal, imageUrl: photo }]));
        fixture.detectChanges();
        const tile = root.querySelector('button.meal img');
        const detail = root.querySelector('img.photo');
        if (!(tile instanceof HTMLImageElement && detail instanceof HTMLImageElement)) {
            throw new Error('Missing meal photos');
        }
        expect(tile.src).toBe(photo);
        expect(detail.src).toBe(photo);
        tile.dispatchEvent(new Event('error'));
        detail.dispatchEvent(new Event('error'));
        ref.setInput('canRecommend', false);
        fixture.detectChanges();
        expect(root.querySelector('img.photo')).toBeNull();
        const plate = root.querySelector('img.plate:not([hidden])');
        expect(plate).toBeInstanceOf(HTMLImageElement);
        expect(tile.src).not.toBe(photo);
        expect(tile.getAttribute('src')).toBe(plate?.getAttribute('src'));
        const action = button(root, 'fd-client-diary-meal-detail button');
        expect(action.closest('fd-ui-button')?.hasAttribute('hidden')).toBe(true);
        action.click();
        expect(recommend).not.toHaveBeenCalled();
    });
});
