import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiPaginationComponent } from 'fd-ui-kit/pagination/fd-ui-pagination';
import { assert, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../../../testing/translate-testing.module';
import { ErrorStateComponent } from '../../../../../../components/shared/error-state/error-state';
import { MealCardComponent } from '../../../../../../components/shared/meal-card/meal-card';
import { AuthService } from '../../../../../../services/auth.service';
import type { Meal } from '../../../../../../shared/models/meal.data';
import { utcInstant } from '../../../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../../../shared/models/semantics/entity-id';
import type { MealDateGroupView } from '../../meal-list-lib/meal-list.types';
import { MealListContentComponent } from './meal-list-content';
import { MealListDayComponent } from './meal-list-day';

const PAGE_INDEX = 2;
const TOTAL_ITEMS = 25;
const TOTAL_PAGES = 3;
const PAGE_SIZE = 10;

describe('MealListContentComponent diary modes', () => {
    it('shows the year for previous-year suggestions and uses the local short form otherwise', async () => {
        const { fixture } = await setupComponentAsync();
        fixture.componentRef.setInput('history', false);
        fixture.componentRef.setInput('entries', []);
        TestBed.inject(TranslateService).use('ru').subscribe();
        fixture.componentRef.setInput('repeatSuggestion', { sourceDate: '2025-12-31', labelKey: 'PREVIOUS', includeYear: true });
        fixture.detectChanges();
        const day = fixture.debugElement.query(By.directive(MealListDayComponent)).componentInstance as MealListDayComponent;
        expect(day['datePattern']()).toBe('mediumDate');
        fixture.componentRef.setInput('repeatSuggestion', { sourceDate: '2026-01-01', labelKey: 'PREVIOUS', includeYear: false });
        fixture.detectChanges();
        expect(day['datePattern']()).toBe('d MMM');
    });
    it('forwards day controls and meal repeat without opening the meal', async () => {
        const meal = createMeal();
        const { fixture, component } = await setupComponentAsync();
        fixture.componentRef.setInput('history', false);
        fixture.componentRef.setInput('entries', [meal, createMeal({ id: entityId<'meal'>('meal-2') })]);
        fixture.componentRef.setInput('timeZoneId', 'UTC');
        const add = vi.fn();
        const sort = vi.fn();
        const repeat = vi.fn();
        const repeatDay = vi.fn();
        component.dayRepeated.subscribe(repeatDay);
        const open = vi.fn();
        component.mealTypeAdd.subscribe(add);
        component.sortToggle.subscribe(sort);
        component.mealRepeated.subscribe(repeat);
        component.mealOpened.subscribe(open);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const quick = host.querySelectorAll<HTMLButtonElement>('.quick button');
        const types = ['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK'];
        expect(quick).toHaveLength(types.length);
        quick.forEach(button => {
            button.click();
        });
        expect(add.mock.calls).toEqual(types.map(type => [type]));
        requiredItem(host.querySelectorAll<HTMLButtonElement>('.head button'), 0).click();
        expect(sort).toHaveBeenCalledOnce();
        requiredItem(host.querySelectorAll<HTMLButtonElement>('.head button'), 1).click();
        expect(repeatDay).toHaveBeenCalledWith(undefined);
        requiredItem(host.querySelectorAll<HTMLButtonElement>('.repeat button'), 0).click();
        expect(repeat).toHaveBeenCalledWith(meal);
        expect(open).not.toHaveBeenCalled();
        expect(host.querySelector('.stamp')?.textContent).toBe('12:00');
    });

    it('keeps repeat available without a sort button on days with at most one meal', async () => {
        const { fixture } = await setupComponentAsync();
        fixture.componentRef.setInput('history', false);
        const host = fixture.nativeElement as HTMLElement;
        for (const entries of [[], [createMeal()]]) {
            fixture.componentRef.setInput('entries', entries);
            fixture.detectChanges();
            expect(host.querySelector('.sort')).toBeNull();
            expect(host.textContent).toContain('MEAL_LIST.REPEAT_DAY.');
        }
    });
});

describe('MealListContentComponent history range', () => {
    it('shows which boundary is active and includes the year for an older range', async () => {
        const { fixture } = await setupComponentAsync();
        const host = fixture.nativeElement as HTMLElement;
        const start = new Date('2025-12-22T00:00:00');
        const end = new Date('2025-12-29T00:00:00');
        fixture.componentRef.setInput('currentYear', start.getFullYear() + 1);
        fixture.componentRef.setInput('dateRange', { start, end: null });
        fixture.detectChanges();
        expect(host.querySelector('.history h2')?.textContent).toContain('MEAL_LIST.PERIOD_FROM');
        fixture.componentRef.setInput('dateRange', { start: null, end });
        fixture.detectChanges();
        expect(host.querySelector('.history h2')?.textContent).toContain('MEAL_LIST.PERIOD_UNTIL');
        fixture.componentRef.setInput('dateRange', { start, end });
        fixture.detectChanges();
        expect(host.querySelector('.history h2')?.textContent).toContain('2025');
    });

    it('keeps the active date range, collapses a day and passes its calendar date to both actions', async () => {
        const group = createGroup([createMeal()]);
        const { fixture, component } = await setupComponentAsync({ groups: [group] });
        const selected = vi.fn();
        const add = vi.fn();
        component.daySelected.subscribe(selected);
        component.dayAdd.subscribe(add);
        const repeatDay = vi.fn();
        component.dayRepeated.subscribe(repeatDay);
        const start = new Date('2026-05-10T00:00:00');
        fixture.componentRef.setInput('currentYear', start.getFullYear());
        fixture.componentRef.setInput('dateRange', { start, end: new Date('2026-05-16T00:00:00') });
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('.history h2')?.textContent).toMatch(/May.*10.*16/);
        expect(host.querySelector('.history h2')?.textContent).not.toContain('2026');
        const toggle = host.querySelector('.day-head');
        assert.instanceOf(toggle, HTMLButtonElement);
        toggle.click();
        fixture.detectChanges();
        expect(toggle.getAttribute('aria-expanded')).toBe('false');
        expect(host.querySelector('fd-meal-card')).toBeNull();
        toggle.click();
        fixture.detectChanges();
        const actions = host.querySelectorAll<HTMLButtonElement>('.footer button');
        requiredItem(actions, 0).click();
        requiredItem(actions, 1).click();
        requiredItem(actions, 2).click();
        expect(repeatDay).toHaveBeenCalledWith(group.date);
        expect(selected).toHaveBeenCalledWith(group.date);
        expect(add).toHaveBeenCalledWith(group.date);
    });
});

describe('MealListContentComponent daily summary', () => {
    it('shows whole-day totals and their own dated targets even when the page contains only a subset of meals', async () => {
        const summary = {
            date: '2026-12-27',
            totalCalories: 1200,
            mealCount: 4,
            totalProteins: 123,
            proteinGoal: 258.48,
            totalFats: 32,
            fatGoal: 88.12,
            totalCarbs: 95,
            carbGoal: 132.76,
            totalFiber: 10,
            fiberGoal: 13,
        };
        const { fixture } = await setupComponentAsync({ groups: [{ ...createGroup([]), summary }] });
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const labels = Array.from(host.querySelectorAll('fd-meal-day-macros .nutrient'), el => el.textContent.replaceAll(',', '.'));
        const nutrientCount = 4;
        expect(labels).toHaveLength(nutrientCount);
        expect(labels[0]).toMatch(/123\s*\/\s*258\.5/);
        expect(labels[3]).toMatch(/10\s*\/\s*13/);
    });
});

describe('MealListContentComponent', () => {
    it('should render error state and emit retry', async () => {
        const { component, fixture } = await setupComponentAsync({ errorKey: 'ERRORS.LOAD_FAILED_TITLE' });
        const retrySpy = vi.fn();
        component['retry'].subscribe(retrySpy);

        fixture.detectChanges();
        const errorState = fixture.debugElement.query(By.directive(ErrorStateComponent)).componentInstance as ErrorStateComponent;
        errorState.retry.emit();

        expect(errorState.titleKey()).toBe('ERRORS.LOAD_FAILED_TITLE');
        expect(retrySpy).toHaveBeenCalledOnce();
    });

    it('should render empty state and emit add request', async () => {
        const { component, fixture } = await setupComponentAsync({ emptyState: 'empty' });
        const mealAddSpy = vi.fn();
        component['mealAdd'].subscribe(mealAddSpy);

        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const button = host.querySelector<HTMLElement>('fd-ui-button');
        button?.click();

        expect(getFixtureText(fixture)).toContain('MEAL_LIST.EMPTY_TITLE');
        expect(mealAddSpy).toHaveBeenCalledOnce();
    });

    it.each([true, false])('offers to recover an empty history (only dates %s)', async onlyDateFilter => {
        const { fixture, component } = await setupComponentAsync({ emptyState: 'no-results' });
        fixture.componentRef.setInput('onlyDateFilter', onlyDateFilter);
        const reset = vi.fn();
        component.filtersReset.subscribe(reset);
        fixture.detectChanges();
        expect(getFixtureText(fixture)).toContain(onlyDateFilter ? 'MEAL_LIST.SHOW_ALL_TIME' : 'MEAL_LIST.RESET_FILTERS');
        expect(getFixtureText(fixture)).not.toContain('MEAL_LIST.ADD_FIRST_MEAL_BUTTON');
        fixture.debugElement.query(By.css('.meal-list__empty-state fd-ui-button')).triggerEventHandler('click');
        expect(reset).toHaveBeenCalledOnce();
    });

    it('should pass meal loading state and emit card events with selected meal', async () => {
        const meal = createMeal();
        const { component, fixture } = await setupComponentAsync({
            groups: [createGroup([meal])],
            favoriteLoadingIds: new Set([meal.id]),
        });
        const openedSpy = vi.fn();
        component['mealOpened'].subscribe(openedSpy);

        fixture.detectChanges();
        const mealCard = fixture.debugElement.query(By.directive(MealCardComponent)).componentInstance as MealCardComponent;
        mealCard.open.emit();

        expect(mealCard.favoriteLoading()).toBe(true);
        expect(openedSpy).toHaveBeenCalledWith(meal);
    });

    it('should emit favorite toggle from card when meal is not loading', async () => {
        const meal = createMeal();
        const { component, fixture } = await setupComponentAsync({
            groups: [createGroup([meal])],
            favoriteLoadingIds: new Set(),
        });
        const favoriteToggleSpy = vi.fn();
        component['mealFavoriteToggle'].subscribe(favoriteToggleSpy);

        fixture.detectChanges();
        const mealCard = fixture.debugElement.query(By.directive(MealCardComponent)).componentInstance as MealCardComponent;
        mealCard.favoriteToggle.emit();

        expect(favoriteToggleSpy).toHaveBeenCalledWith(meal);
    });

    it('should emit page changes when pagination is visible', async () => {
        const { component, fixture } = await setupComponentAsync({ totalPages: TOTAL_PAGES, totalItems: TOTAL_ITEMS });
        const pageIndexChangeSpy = vi.fn();
        component['pageIndexChange'].subscribe(pageIndexChangeSpy);

        fixture.detectChanges();
        const pagination = fixture.debugElement.query(By.directive(FdUiPaginationComponent)).componentInstance as FdUiPaginationComponent;
        pagination['goToPage'](PAGE_INDEX);

        expect(pagination['length']()).toBe(TOTAL_ITEMS);
        expect(pagination['pageSize']()).toBe(PAGE_SIZE);
        expect(pageIndexChangeSpy).toHaveBeenCalledWith(PAGE_INDEX);
    });

    it('should hide pagination when only one page exists', async () => {
        const { fixture } = await setupComponentAsync({ totalPages: 1 });

        fixture.detectChanges();

        expect(fixture.debugElement.query(By.directive(FdUiPaginationComponent))).toBeNull();
    });
});

async function setupComponentAsync(
    overrides: Partial<{
        currentPageIndex: number;
        emptyState: 'empty' | 'no-results' | null;
        errorKey: string | null;
        favoriteLoadingIds: ReadonlySet<string>;
        groups: readonly MealDateGroupView[];
        isPlannedOpen: boolean;
        isLoading: boolean;
        plannedGroups: readonly MealDateGroupView[];
        totalItems: number;
        totalPages: number;
    }> = {},
): Promise<{
    component: MealListContentComponent;
    fixture: ComponentFixture<MealListContentComponent>;
}> {
    await TestBed.resetTestingModule()
        .configureTestingModule({
            imports: [MealListContentComponent],
            providers: [
                provideTranslateTesting(),
                { provide: AuthService, useValue: { isAuthenticated: signal(true) } },
                { provide: FdUiDialogService, useValue: { open: vi.fn() } },
            ],
        })
        .compileComponents();

    const fixture = TestBed.createComponent(MealListContentComponent);
    setComponentInputs(fixture, overrides);

    return {
        component: fixture.componentInstance,
        fixture,
    };
}

function setComponentInputs(
    fixture: ComponentFixture<MealListContentComponent>,
    overrides: Partial<{
        currentPageIndex: number;
        emptyState: 'empty' | 'no-results' | null;
        errorKey: string | null;
        favoriteLoadingIds: ReadonlySet<string>;
        groups: readonly MealDateGroupView[];
        isPlannedOpen: boolean;
        isLoading: boolean;
        plannedGroups: readonly MealDateGroupView[];
        totalItems: number;
        totalPages: number;
    }>,
): void {
    const inputs = {
        currentPageIndex: 0,
        emptyState: null,
        errorKey: null,
        favoriteLoadingIds: new Set<string>(),
        groups: [],
        isLoading: false,
        isPlannedOpen: false,
        plannedGroups: [],
        totalItems: 0,
        totalPages: 1,
        ...overrides,
    };

    fixture.componentRef.setInput('errorKey', inputs.errorKey);
    fixture.componentRef.setInput('isLoading', inputs.isLoading);
    fixture.componentRef.setInput('emptyState', inputs.emptyState);
    fixture.componentRef.setInput('plannedGroups', inputs.plannedGroups);
    fixture.componentRef.setInput('isPlannedOpen', inputs.isPlannedOpen);
    fixture.componentRef.setInput('groups', inputs.groups);
    fixture.componentRef.setInput('totalPages', inputs.totalPages);
    fixture.componentRef.setInput('totalItems', inputs.totalItems);
    fixture.componentRef.setInput('currentPageIndex', inputs.currentPageIndex);
    fixture.componentRef.setInput('favoriteLoadingIds', inputs.favoriteLoadingIds);
}

function getFixtureText(fixture: ComponentFixture<MealListContentComponent>): string {
    const host = fixture.nativeElement as HTMLElement;
    return host.textContent;
}

function createGroup(items: Meal[]): MealDateGroupView {
    return {
        date: new Date('2026-05-14T00:00:00Z'),
        dateLabel: 'May 14',
        items,
    };
}

function createMeal(overrides: Partial<Meal> = {}): Meal {
    return {
        id: entityId<'meal'>('meal-1'),
        date: utcInstant('2026-05-14T12:00:00Z'),
        mealType: 'LUNCH',
        comment: null,
        imageUrl: null,
        imageAssetId: null,
        totalCalories: 500,
        totalProteins: 30,
        totalFats: 20,
        totalCarbs: 50,
        totalFiber: 5,
        totalAlcohol: 0,
        isNutritionAutoCalculated: true,
        preMealSatietyLevel: null,
        postMealSatietyLevel: null,
        items: [],
        aiSessions: [],
        ...overrides,
    };
}
