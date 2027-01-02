import { computed, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TranslateService } from '@ngx-translate/core';
import { FdUiConfirmDialogComponent } from 'fd-ui-kit/dialog/fd-ui-confirm-dialog';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiPieChartComponent } from 'fd-ui-kit/pie-chart/fd-ui-pie-chart';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { firstValueFrom, of, Subject } from 'rxjs';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { waitForAsyncTasksAsync } from '../../../../../testing/async-testing';
import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { AuthService } from '../../../../services/auth.service';
import { RecipeLookupService } from '../../../../shared/api/recipe-lookup.service';
import { UserService } from '../../../../shared/api/user.service';
import { MealSourceType } from '../../../../shared/models/meal.data';
import { MeasurementUnit, type Product, ProductType, ProductVisibility } from '../../../../shared/models/product.data';
import { type Recipe, RecipeVisibility } from '../../../../shared/models/recipe.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { CurrentLocalDayService } from '../../../../shared/platform/current-local-day.service';
import { RecipePortionDialogService } from '../../../recipes/contracts/recipe-detail';
import { DAILY_NUTRITION } from '../../../statistics/contracts/daily-nutrition';
import { MEAL_MANAGE_COMMENT_LIMIT } from '../../lib/manage/meal-manage.config';
import { MealManageFacade } from '../../lib/manage/meal-manage.facade';
import { type QuickMealDetails, type QuickMealItem, QuickMealService } from '../../lib/quick/quick-meal.service';
import { QuickMealBalanceFacade } from '../../lib/quick/quick-meal-balance.facade';
import type { QuickMealBalance } from '../../lib/quick/quick-meal-nutrition';
import { servingMassFromObservation, UNKNOWN_SERVING_MASS } from '../../lib/recipe-serving/recipe-display-amount';
import type { CommittedMealItemFormValues, MealManualItemDialogResult } from '../manage/meal-manage-lib/meal-manage.types';
import { QuickMealDrawerComponent } from './quick-meal-drawer';
import { QuickMealPanelComponent } from './quick-meal-panel';
import { QuickMealSummaryComponent } from './quick-meal-summary';

const PRODUCT_AMOUNT = 150;
const RECIPE_SERVINGS = 2;
const RECIPE_GRAMS = 300;
const RECIPE_MASS = servingMassFromObservation(RECIPE_GRAMS / RECIPE_SERVINGS);
const UPDATED_RECIPE_SERVINGS = 5;
const PRE_MEAL_SATIETY_LEVEL = 3;
const DEFAULT_SATIETY_LEVEL = 5;

const product: Product = {
    id: entityId<'product'>('product-1'),
    name: 'Yogurt',
    productType: ProductType.Dairy,
    baseUnit: MeasurementUnit.G,
    baseAmount: 100,
    defaultPortionAmount: 100,
    caloriesPerBase: 80,
    proteinsPerBase: 5,
    fatsPerBase: 3,
    carbsPerBase: 8,
    fiberPerBase: 0,
    alcoholPerBase: 0,
    usageCount: 0,
    visibility: ProductVisibility.Private,
    createdAt: new Date('2026-05-14T00:00:00Z'),
    isOwnedByCurrentUser: true,
    qualityScore: 80,
    qualityGrade: 'green',
};

const recipe: Recipe = {
    id: entityId<'recipe'>('recipe-1'),
    name: 'Soup',
    servings: 4,
    visibility: RecipeVisibility.Private,
    usageCount: 0,
    createdAt: utcInstant('2026-05-14T00:00:00Z'),
    isOwnedByCurrentUser: true,
    isNutritionAutoCalculated: true,
    steps: [],
};

type QuickMealServiceMock = {
    addItems: ReturnType<typeof vi.fn>;
    addProductWithUndo: ReturnType<typeof vi.fn>;
    addRecipe: ReturnType<typeof vi.fn>;
    clear: ReturnType<typeof vi.fn>;
    clearWithUndo: ReturnType<typeof vi.fn>;
    undoKind: QuickMealService['undoKind'];
    undoLast: ReturnType<typeof vi.fn>;
    details: ReturnType<typeof signal<QuickMealDetails>>;
    hasItems: ReturnType<typeof computed<boolean>>;
    isSaving: ReturnType<typeof signal<boolean>>;
    items: ReturnType<typeof signal<QuickMealItem[]>>;
    removeItem: ReturnType<typeof vi.fn>;
    saveDraft: ReturnType<typeof vi.fn>;
    updateDetails: ReturnType<typeof vi.fn>;
    updateItem: ReturnType<typeof vi.fn>;
};

type MealManageFacadeMock = {
    prepareRecipeItemAsync: ReturnType<typeof vi.fn<MealManageFacade['prepareRecipeItemAsync']>>;
};

describe('Quick meal panel', () => {
    it('keeps only one editor, dismisses it when hidden and ignores the last click on an emptied draft', () => {
        const draft = createQuickMealServiceMock([createRecipeDraftItem()]);
        const closed = new Subject<void>();
        const close = vi.fn();
        const open = vi.fn().mockReturnValue({ close, afterClosed: () => closed });
        TestBed.configureTestingModule({
            imports: [QuickMealPanelComponent],
            providers: [
                provideTranslateTesting(),
                { provide: QuickMealService, useValue: draft },
                { provide: FdUiDialogService, useValue: { open } },
                { provide: CurrentLocalDayService, useValue: { today: signal(new Date('2027-01-01T00:00')) } },
            ],
        });
        const fixture = TestBed.createComponent(QuickMealPanelComponent);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const button = requiredItem(host.querySelectorAll('button'), 0);
        expect(button.textContent).toContain('MEAL_TYPES.OTHER');
        expect(button.textContent).toContain('2026');
        draft.details.update(value => ({ ...value, date: '2027-01-04' }));
        fixture.detectChanges();
        expect(button.querySelector('.draft-panel__date')?.textContent).toContain('4');
        expect(button.textContent).not.toContain('2027');
        button.click();
        button.click();
        expect(open).toHaveBeenCalledExactlyOnceWith(QuickMealDrawerComponent, { preset: 'form', size: 'md' });
        fixture.componentRef.setInput('visible', false);
        fixture.detectChanges();
        expect(close).toHaveBeenCalledOnce();
        closed.next();
        expect(host.querySelector('button')).toBeNull();
        draft.details.update(value => ({ ...value, date: 'invalid' }));
        fixture.componentRef.setInput('visible', true);
        fixture.detectChanges();
        const reopened = requiredItem(host.querySelectorAll('button'), 0);
        expect(reopened.textContent).toContain('invalid');
        reopened.click();
        closed.next();
        draft.items.set([]);
        reopened.click();
        expect(open).toHaveBeenCalledTimes(2);
    });
});

describe('Quick meal forecast', () => {
    it('hides the forecast for incomplete diary data without hiding the draft energy', async () => {
        const draft = createQuickMealServiceMock([{ key: 'milk', type: 'product', product, amount: PRODUCT_AMOUNT }]);
        const read = vi.fn().mockReturnValue(of('incomplete'));
        TestBed.configureTestingModule({
            imports: [QuickMealSummaryComponent],
            providers: [
                provideTranslateTesting(),
                { provide: QuickMealService, useValue: draft },
                { provide: UserService, useValue: { user: signal({ id: 'owner', timeZoneId: 'UTC' }) } },
                { provide: AuthService, useValue: { isAuthenticated: signal(true), getUserId: signal('owner') } },
                { provide: DAILY_NUTRITION, useValue: read },
            ],
        });
        const fixture = TestBed.createComponent(QuickMealSummaryComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(read).toHaveBeenCalledOnce();
        expect(host.querySelector('.meal-balance__energy strong')?.textContent).toContain('120');
        expect(host.textContent).toContain('NUTRITION_COMPLETENESS.DAY_PARTIAL');
        expect(host.querySelector('.meal-balance__forecast')).toBeNull();
    });
});
describe('Quick meal forecast display', () => {
    it('renders energy from each macro and discloses remaining macros with the correct goal state', () => {
        const values = { calories: 120, proteins: 10, fats: 4, carbs: 11 };
        const totals = signal<{ calories: number; proteins: number | null; fats: number; carbs: number }>(values);
        const remaining = signal<QuickMealBalance | null>({ ...values, fats: -2 });
        const balance = {
            totals,
            remaining,
            complete: computed(() => totals().proteins !== null),
            incompleteDay: signal(false),
            failed: signal(false),
            loading: signal(false),
        };
        TestBed.configureTestingModule({ imports: [QuickMealSummaryComponent], providers: [provideTranslateTesting()] }).overrideComponent(
            QuickMealSummaryComponent,
            { set: { providers: [{ provide: QuickMealBalanceFacade, useValue: balance }] } },
        );
        const fixture = TestBed.createComponent(QuickMealSummaryComponent);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const chart = fixture.debugElement.query(By.directive(FdUiPieChartComponent)).injector.get(FdUiPieChartComponent);
        expect(chart.segments()).toMatchObject([{ value: 40 }, { value: 36 }, { value: 44 }]);
        const forecast = requiredItem(host.querySelectorAll<HTMLButtonElement>('.meal-balance__forecast'), 0);
        expect(forecast.textContent).toContain('QUICK_MEAL.LEFT');
        expect(forecast.getAttribute('aria-expanded')).toBe('false');
        forecast.click();
        fixture.detectChanges();
        expect(forecast.getAttribute('aria-expanded')).toBe('true');
        expect(host.querySelector('.meal-balance__remaining b span:not([hidden])')?.textContent).toContain('QUICK_MEAL.OVER');
        remaining.set({ ...values, calories: 0 });
        fixture.detectChanges();
        expect(forecast.textContent).toContain('QUICK_MEAL.REACHED');
        remaining.set({ ...values, calories: -1 });
        fixture.detectChanges();
        expect(forecast.textContent).toContain('QUICK_MEAL.OVER');
        remaining.set(null);
        totals.set({ ...values, proteins: null });
        fixture.detectChanges();
        expect(host.querySelector('.meal-balance__forecast')).toBeNull();
        expect(host.textContent).toContain('QUICK_MEAL.PARTIAL');
        expect(chart.segments()).toEqual([]);
    });
});

describe('QuickMealDrawerComponent date selection', () => {
    it('transfers a local calendar day and clears it without stringifying null', async () => {
        const { component, quickService } = await setupComponentAsync([createRecipeDraftItem()]);
        component['updateDate'](new Date('2026-05-15T00:00'));
        component['updateDate'](null);
        expect(quickService.updateDetails.mock.calls).toEqual([[{ date: '2026-05-15' }], [{ date: '' }]]);
    });
});
describe('QuickMealDrawerComponent state', () => {
    it('should hide when empty unless forceShow is enabled', async () => {
        const { component, fixture, quickService } = await setupComponentAsync([]);

        expect(component['shouldRender']()).toBe(false);

        fixture.componentRef.setInput('forceShow', true);
        fixture.detectChanges();

        expect(component['shouldRender']()).toBe(true);
        expect(quickService.hasItems()).toBe(false);
    });

    it('should build product and recipe item views', async () => {
        const { component } = await setupComponentAsync([
            { key: 'product-product-1', type: 'product', product, amount: PRODUCT_AMOUNT, flashId: 1 },
            { key: 'recipe-recipe-1', type: 'recipe', recipe, amount: RECIPE_SERVINGS },
        ]);

        expect(component['itemViews']().map(item => ({ name: item.name, amount: item.amount, unitKey: item.unitKey }))).toEqual([
            { name: 'Yogurt', amount: PRODUCT_AMOUNT, unitKey: 'GENERAL.UNITS.G' },
            { name: 'Soup', amount: RECIPE_SERVINGS, unitKey: 'QUICK_MEAL.SERVINGS_OTHER' },
        ]);
    });

    it.each([
        { amount: 1, category: 'ONE', label: 'порция', formatted: '1' },
        { amount: 2, category: 'FEW', label: 'порции', formatted: '2' },
        { amount: 5, category: 'MANY', label: 'порций', formatted: '5' },
        { amount: 21, category: 'ONE', label: 'порция', formatted: '21' },
        { amount: 1.5, category: 'OTHER', label: 'порции', formatted: '1,5' },
        { amount: 1.02, category: 'OTHER', label: 'порции', formatted: '1,02' },
    ])('localizes recipe amount and serving category: $amount', async ({ amount, category, label, formatted }) => {
        const { component, fixture } = await setupComponentAsync([{ key: 'recipe-1', type: 'recipe', recipe, amount }]);
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('ru', {
            QUICK_MEAL: { SERVINGS_ONE: 'порция', SERVINGS_FEW: 'порции', SERVINGS_MANY: 'порций', SERVINGS_OTHER: 'порции' },
        });
        translate.use('ru');
        fixture.detectChanges();
        expect(requiredItem(component['itemViews'](), 0).unitKey).toBe(`QUICK_MEAL.SERVINGS_${category}`);
        expect((fixture.nativeElement as HTMLElement).textContent).toContain(`${formatted} ${label}`);

        translate.setTranslation('en', { QUICK_MEAL: { SERVINGS_ONE: 'serving', SERVINGS_OTHER: 'servings' } });
        translate.use('en');
        fixture.detectChanges();
        const englishCategory = amount === 1 ? 'ONE' : 'OTHER';
        expect(requiredItem(component['itemViews'](), 0).unitKey).toBe(`QUICK_MEAL.SERVINGS_${englishCategory}`);
        expect((fixture.nativeElement as HTMLElement).textContent).toContain(`${amount} ${amount === 1 ? 'serving' : 'servings'}`);
    });

    it('should update details and action commands through quick service', async () => {
        const { component, quickService } = await setupComponentAsync([
            { key: 'product-product-1', type: 'product', product, amount: PRODUCT_AMOUNT },
        ]);

        component['updateDate']('2026-05-15');
        component['updateTime']('08:30');
        component['updateComment']('Breakfast');
        component['updatePreMealSatietyLevel'](PRE_MEAL_SATIETY_LEVEL);
        component['updatePostMealSatietyLevel'](null);
        component['remove']('product-product-1');
        component['clear']();
        component['save']();

        expect(quickService.updateDetails).toHaveBeenCalledWith({ date: '2026-05-15' });
        expect(quickService.updateDetails).toHaveBeenCalledWith({ time: '08:30' });
        expect(quickService.updateDetails).toHaveBeenCalledWith({ comment: 'Breakfast' });
        expect(quickService.updateDetails).toHaveBeenCalledWith({ preMealSatietyLevel: PRE_MEAL_SATIETY_LEVEL });
        expect(quickService.updateDetails).toHaveBeenCalledWith({ postMealSatietyLevel: null });
        expect(quickService.removeItem).toHaveBeenCalledWith('product-product-1');
        expect(quickService.clearWithUndo).toHaveBeenCalled();
        expect(quickService.clear).not.toHaveBeenCalled();
        expect(quickService.saveDraft).toHaveBeenCalled();
    });

    it('should reset collapsed and details state when items are cleared', async () => {
        const { component, quickService, fixture } = await setupComponentAsync([
            { key: 'product-product-1', type: 'product', product, amount: PRODUCT_AMOUNT },
        ]);
        component['toggleCollapsed']();
        component['toggleDetails']();

        quickService.items.set([]);
        fixture.detectChanges();

        expect(component['isCollapsed']()).toBe(false);
        expect(component['isDetailsExpanded']()).toBe(false);
    });
});

describe('QuickMealDrawerComponent adding more food', () => {
    it('shows the weight next to servings only when the yield is known', async () => {
        const { component, fixture } = await setupComponentAsync([
            { ...createRecipeDraftItem(), type: 'recipe', recipe: { ...recipe, cookedWeightGrams: 600 } },
        ]);
        expect(requiredItem(component['itemViews'](), 0).grams).toBe(RECIPE_GRAMS);
        expect((fixture.nativeElement as HTMLElement).querySelector('.quick-meal__grams')?.textContent).toContain('300 GENERAL.UNITS.G');
    });

    it('adds a product without replacing the existing meal or saving it', async () => {
        const { fixture, quickService } = await setupComponentAsync([createRecipeDraftItem()]);
        mockEditDialogResult({
            sourceType: MealSourceType.Product,
            product,
            recipe: null,
            amount: PRODUCT_AMOUNT,
            recipeMass: UNKNOWN_SERVING_MASS,
        });
        const add = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button')).find(button =>
            button.textContent.includes('QUICK_MEAL.ADD_MORE'),
        );
        if (!(add instanceof HTMLButtonElement)) {
            throw new Error('Expected the add more button');
        }
        add.click();
        await flushPromisesAsync();
        expect(quickService.addProductWithUndo).toHaveBeenCalledExactlyOnceWith(product, PRODUCT_AMOUNT);
        expect(quickService.updateItem).not.toHaveBeenCalled();
        expect(quickService.saveDraft).not.toHaveBeenCalled();
    });

    it('adds a product and a recipe in one undoable operation, converting recipe grams to servings', async () => {
        const { component, quickService } = await setupComponentAsync([createRecipeDraftItem()]);
        mockEditDialogResult({
            sourceType: MealSourceType.Product,
            product,
            recipe: null,
            amount: PRODUCT_AMOUNT,
            recipeMass: UNKNOWN_SERVING_MASS,
            additional: [createRecipeDialogResult(RECIPE_GRAMS)],
        });
        component['edit'](null);
        await flushPromisesAsync();
        expect(quickService.addItems).toHaveBeenCalledExactlyOnceWith([
            { key: 'product-product-1', type: 'product', product, amount: PRODUCT_AMOUNT },
            createRecipeDraftItem(),
        ]);
        expect(quickService.addProductWithUndo).not.toHaveBeenCalled();
        expect(quickService.addRecipe).not.toHaveBeenCalled();
        expect(quickService.updateItem).not.toHaveBeenCalled();
    });

    it('converts the grams from the add dialog into servings without replacing a row', async () => {
        const { component, quickService } = await setupComponentAsync([createRecipeDraftItem()]);
        mockEditDialogResult(createRecipeDialogResult(RECIPE_GRAMS));
        component['edit'](null);
        await flushPromisesAsync();
        expect(quickService.addRecipe).toHaveBeenCalledExactlyOnceWith(recipe, RECIPE_SERVINGS);
        expect(quickService.updateItem).not.toHaveBeenCalled();
    });

    it('ignores a late addition after the draft changed', async () => {
        const { component, quickService } = await setupComponentAsync([createRecipeDraftItem()]);
        const closed = new Subject<MealManualItemDialogResult>();
        TestBed.inject(FdUiDialogService).open = vi.fn().mockReturnValue({ afterClosed: () => closed, close: vi.fn() });
        component['edit'](null);
        quickService.items.set([createRecipeDraftItem()]);
        closed.next(createRecipeDialogResult(RECIPE_GRAMS));
        await flushPromisesAsync();
        expect(quickService.addRecipe).not.toHaveBeenCalled();
    });
});

describe('QuickMealDrawerComponent canceled portion dialogs', () => {
    it('does not open a product or recipe portion if the row disappeared during lazy loading', async () => {
        const drink: QuickMealItem = { key: 'product', type: 'product', product, amount: PRODUCT_AMOUNT };
        const dish = createRecipeDraftItem();
        const { component, quickService } = await setupComponentAsync([drink, dish]);
        const openProduct = vi.spyOn(TestBed.inject(FdUiDialogService), 'open');
        const openRecipe = vi.spyOn(TestBed.inject(RecipePortionDialogService), 'openAsync');
        for (const item of [drink, dish]) {
            component['editPortion'](item);
            expect(component['editingItemKey']()).toBe(item.key);
            component['remove'](item.key);
            await flushPromisesAsync();
        }
        expect(component['editingItemKey']()).toBeNull();
        expect(openProduct).not.toHaveBeenCalled();
        expect(openRecipe).not.toHaveBeenCalled();
        expect(quickService.items()).toEqual([]);
    });
    it.each([true, false])('reports a failed portion request only while its row is current (removed=%s)', async removed => {
        const item: QuickMealItem = { key: 'product', type: 'product', product, amount: PRODUCT_AMOUNT };
        const { component, quickService } = await setupComponentAsync([item]);
        const reportError = vi.spyOn(TestBed.inject(FdUiToastService), 'error');
        const pending = new Subject<never>();
        const open = vi.fn().mockReturnValue({ close: vi.fn(), afterClosed: () => pending });
        TestBed.inject(FdUiDialogService).open = open;
        component['editPortion'](item);
        await vi.waitFor(() => {
            expect(pending.observed).toBe(true);
        });
        if (removed) {
            component['remove'](item.key);
        }
        pending.error(new Error('Portion unavailable'));
        await flushPromisesAsync();

        if (removed) {
            expect(reportError).not.toHaveBeenCalled();
        } else {
            expect(reportError).toHaveBeenCalledExactlyOnceWith('ERRORS.LOAD_FAILED_TITLE');
        }
        expect(component['editingItemKey']()).toBeNull();
        expect(quickService.updateItem).not.toHaveBeenCalled();
    });
});

describe('QuickMealDrawerComponent portion controls', () => {
    it('opens only the selected recipe portion and invalidates it when the row is removed', async () => {
        const item = createRecipeDraftItem();
        const { component, fixture, mealManageFacade, quickService } = await setupComponentAsync([item]);
        const pending = new Subject<boolean>();
        const open = vi.spyOn(TestBed.inject(RecipePortionDialogService), 'openAsync').mockReturnValue(firstValueFrom(pending));
        quickAction(fixture.nativeElement as HTMLElement, 'QUICK_MEAL.PORTION_NAMED').click();
        component['editPortion'](item);
        await vi.waitFor(() => {
            expect(open).toHaveBeenCalledOnce();
        });
        const [selectedId, options] = requiredItem(open.mock.calls, 0);
        expect(selectedId).toBe(recipe.id);
        expect(options).toMatchObject({ editDraft: true, rowKey: item.key });
        expect(options?.isCurrent?.()).toBe(true);
        expect(mealManageFacade.prepareRecipeItemAsync).not.toHaveBeenCalled();
        component['remove'](item.key);
        expect(options?.isCurrent?.()).toBe(false);
        pending.next(false);
        await flushPromisesAsync();
        expect(component['editingItemKey']()).toBeNull();
        expect(quickService.updateItem).not.toHaveBeenCalled();
    });
    it('ignores stale and canceled product portions and prevents overlapping edits', async () => {
        const item: QuickMealItem = { key: 'product', type: 'product', product, amount: PRODUCT_AMOUNT };
        const { component, quickService } = await setupComponentAsync([item]);
        const result = new Subject<number | undefined>();
        const close = vi.fn();
        const open = vi.fn().mockReturnValue({ close, afterClosed: () => result });
        TestBed.inject(FdUiDialogService).open = open;
        component['editPortion'](item);
        component['editPortion'](item);
        await vi.waitFor(() => {
            expect(open).toHaveBeenCalledOnce();
        });
        result.next(undefined);
        await vi.waitFor(() => {
            expect(component['editingItemKey']()).toBeNull();
        });
        component['editPortion'](item);
        await vi.waitFor(() => {
            expect(open).toHaveBeenCalledTimes(2);
        });
        component['remove'](item.key);
        expect(close).toHaveBeenCalledOnce();
        result.next(1);
        expect(quickService.updateItem).not.toHaveBeenCalled();
        expect(quickService.items()).toEqual([]);
    });
});
describe('QuickMealDrawerComponent edit', () => {
    it('should update product item after edit dialog is saved', async () => {
        const { component, quickService } = await setupComponentAsync([
            { key: 'product-product-1', type: 'product', product, amount: PRODUCT_AMOUNT },
        ]);
        mockEditDialogResult({
            sourceType: MealSourceType.Product,
            product,
            recipe: null,
            amount: PRODUCT_AMOUNT,
            recipeMass: UNKNOWN_SERVING_MASS,
        });

        component['edit'](requiredItem(quickService.items(), 0));
        await flushPromisesAsync();

        expect(quickService.updateItem).toHaveBeenCalledWith('product-product-1', {
            key: 'product-product-1',
            type: 'product',
            product,
            amount: PRODUCT_AMOUNT,
        });
    });

    it('uses the selected serving version for the edited row', async () => {
        const { component, quickService } = await setupComponentAsync([
            { key: 'product-product-1', type: 'product', product, amount: PRODUCT_AMOUNT },
        ]);
        const selected = { ...recipe, servingRevision: 'new-basis' };
        mockEditDialogResult({
            sourceType: MealSourceType.Recipe,
            product: null,
            recipe: selected,
            amount: RECIPE_GRAMS,
            recipeMass: RECIPE_MASS,
        });

        component['edit'](requiredItem(quickService.items(), 0));
        await flushPromisesAsync();

        expect(quickService.updateItem).toHaveBeenCalledWith('product-product-1', {
            key: 'recipe-recipe-1-vnew-basis',
            type: 'recipe',
            recipe: selected,
            amount: RECIPE_SERVINGS,
        });
    });

    it('should convert recipe grams back to servings after edit dialog is saved', async () => {
        const { component, quickService, mealManageFacade } = await setupComponentAsync([
            { key: 'recipe-recipe-1', type: 'recipe', recipe, amount: RECIPE_SERVINGS },
        ]);
        mealManageFacade.prepareRecipeItemAsync.mockResolvedValue(createPreparedRecipeItem());
        mockEditDialogResult(createRecipeDialogResult(RECIPE_GRAMS));

        component['edit'](requiredItem(quickService.items(), 0));
        await flushPromisesAsync();

        expect(mealManageFacade.prepareRecipeItemAsync).toHaveBeenCalledWith(recipe, RECIPE_SERVINGS);
        expect(quickService.updateItem).toHaveBeenCalledWith('recipe-recipe-1', {
            key: 'recipe-recipe-1',
            type: 'recipe',
            recipe,
            amount: RECIPE_SERVINGS,
        });
    });
});

describe('QuickMealDrawerComponent pending edits', () => {
    it('blocks duplicate preparation and saving while keeping draft cancellation available', async () => {
        const { component, fixture, mealManageFacade, quickService } = await setupComponentAsync([createRecipeDraftItem()]);
        const weight = deferRecipeWeight(mealManageFacade);
        const item = requiredItem(quickService.items(), 0);
        component['edit'](item);
        component['edit'](item);
        component['save']();
        fixture.detectChanges();

        const root = fixture.nativeElement as HTMLElement;
        expect(root.querySelector<HTMLButtonElement>('.quick-meal__item-action button')?.disabled).toBe(true);
        expect(root.querySelector<HTMLButtonElement>('.quick-meal__save button')?.disabled).toBe(true);
        const clear = quickAction(root, 'QUICK_MEAL.CLEAR');
        expect(clear.disabled).toBe(false);
        expect(mealManageFacade.prepareRecipeItemAsync).toHaveBeenCalledTimes(1);
        expect(quickService.saveDraft).not.toHaveBeenCalled();

        const open = vi.fn().mockReturnValue({ afterClosed: () => of(true), close: vi.fn() });
        TestBed.inject(FdUiDialogService).open = open;
        clear.click();
        weight.next(createPreparedRecipeItem());
        await flushPromisesAsync();
        expect(open).toHaveBeenCalledExactlyOnceWith(FdUiConfirmDialogComponent, expect.objectContaining({ preset: 'confirm' }));
        expect(quickService.clearWithUndo).toHaveBeenCalledOnce();
        expect(quickService.items()).toEqual([]);
    });

    it('keeps one edit operation until its dialog closes and allows another afterward', async () => {
        const { component, quickService, mealManageFacade } = await setupComponentAsync([createRecipeDraftItem()]);
        const { closed } = mockPendingEditDialog();
        const item = requiredItem(quickService.items(), 0);
        component['edit'](item);
        await flushPromisesAsync();
        component['edit'](item);
        expect(vi.spyOn(TestBed.inject(FdUiDialogService), 'open')).toHaveBeenCalledTimes(1);
        expect(mealManageFacade.prepareRecipeItemAsync).toHaveBeenCalledTimes(1);

        closed.next(null);
        await flushPromisesAsync();
        component['edit'](item);
        await flushPromisesAsync();
        expect(vi.spyOn(TestBed.inject(FdUiDialogService), 'open')).toHaveBeenCalledTimes(2);
        closed.next(null);
        await flushPromisesAsync();
    });

    it('does not open a prepared editor after its item was removed', async () => {
        const { component, quickService, mealManageFacade } = await setupComponentAsync([createRecipeDraftItem()]);
        const weight = deferRecipeWeight(mealManageFacade);
        const item = requiredItem(quickService.items(), 0);
        component['edit'](item);
        component['remove'](item.key);
        weight.next(createPreparedRecipeItem());
        await flushPromisesAsync();

        expect(vi.spyOn(TestBed.inject(FdUiDialogService), 'open')).not.toHaveBeenCalled();
        expect(quickService.items()).toEqual([]);
        expect(quickService.updateItem).not.toHaveBeenCalled();
    });
});

describe('QuickMealDrawerComponent draft changes during editing', () => {
    it('rejects preparation for an item replaced with the same key', async () => {
        const { component, quickService, mealManageFacade } = await setupComponentAsync([createRecipeDraftItem()]);
        const weight = deferRecipeWeight(mealManageFacade);
        const item = requiredItem(quickService.items(), 0);
        component['edit'](item);
        quickService.items.set([{ ...item, amount: item.amount + 1 }]);
        weight.next(createPreparedRecipeItem());
        await flushPromisesAsync();

        expect(vi.spyOn(TestBed.inject(FdUiDialogService), 'open')).not.toHaveBeenCalled();
        expect(quickService.updateItem).not.toHaveBeenCalled();
        expect(requiredItem(quickService.items(), 0).amount).toBe(item.amount + 1);
    });

    it('does not let a canceled preparation release a newer edit operation', async () => {
        const { component, quickService, mealManageFacade } = await setupComponentAsync([createRecipeDraftItem()]);
        const first = new Subject<CommittedMealItemFormValues>();
        const second = new Subject<CommittedMealItemFormValues>();
        mealManageFacade.prepareRecipeItemAsync.mockReturnValueOnce(firstValueFrom(first)).mockReturnValueOnce(firstValueFrom(second));
        component['edit'](requiredItem(quickService.items(), 0));
        component['clear']();
        const replacement = createRecipeDraftItem();
        quickService.items.set([replacement]);
        component['edit'](replacement);
        first.next(createPreparedRecipeItem());
        await flushPromisesAsync();
        component['edit'](replacement);
        expect(mealManageFacade.prepareRecipeItemAsync).toHaveBeenCalledTimes(2);
        expect(vi.spyOn(TestBed.inject(FdUiDialogService), 'open')).not.toHaveBeenCalled();

        mockEditDialogResult(null);
        second.next(createPreparedRecipeItem());
        await flushPromisesAsync();
        expect(vi.spyOn(TestBed.inject(FdUiDialogService), 'open')).toHaveBeenCalledTimes(1);
    });

    it('cancels pending preparation when the shared draft is reset', async () => {
        const { component, fixture, quickService, mealManageFacade } = await setupComponentAsync([createRecipeDraftItem()]);
        const weight = deferRecipeWeight(mealManageFacade);
        component['edit'](requiredItem(quickService.items(), 0));
        quickService.items.set([]);
        fixture.detectChanges();
        weight.next(createPreparedRecipeItem());
        await flushPromisesAsync();

        expect(vi.spyOn(TestBed.inject(FdUiDialogService), 'open')).not.toHaveBeenCalled();
        expect(quickService.updateItem).not.toHaveBeenCalled();
    });
});

describe('QuickMealDrawerComponent edit ownership', () => {
    it('does not open a pending editor after the drawer is destroyed', async () => {
        const { component, fixture, quickService, mealManageFacade } = await setupComponentAsync([createRecipeDraftItem()]);
        const weight = deferRecipeWeight(mealManageFacade);
        component['edit'](requiredItem(quickService.items(), 0));
        fixture.destroy();
        weight.next(createPreparedRecipeItem());
        await flushPromisesAsync();

        expect(vi.spyOn(TestBed.inject(FdUiDialogService), 'open')).not.toHaveBeenCalled();
        expect(quickService.updateItem).not.toHaveBeenCalled();
    });

    it('closes an active editor when its drawer is destroyed', async () => {
        const { component, fixture, quickService } = await setupComponentAsync([createRecipeDraftItem()]);
        const { close } = mockPendingEditDialog();
        component['edit'](requiredItem(quickService.items(), 0));
        await flushPromisesAsync();
        fixture.destroy();
        await flushPromisesAsync();

        expect(close).toHaveBeenCalledExactlyOnceWith();
        expect(quickService.updateItem).not.toHaveBeenCalled();
    });

    it('does not apply a dialog result to a replaced draft item', async () => {
        const { component, quickService } = await setupComponentAsync([createRecipeDraftItem()]);
        const { closed } = mockPendingEditDialog();
        const original = requiredItem(quickService.items(), 0);
        component['edit'](original);
        await flushPromisesAsync();
        quickService.items.set([{ ...original, amount: UPDATED_RECIPE_SERVINGS }]);
        closed.next(createRecipeDialogResult(RECIPE_GRAMS));
        await flushPromisesAsync();

        expect(quickService.updateItem).not.toHaveBeenCalled();
        expect(requiredItem(quickService.items(), 0).amount).toBe(UPDATED_RECIPE_SERVINGS);
    });

    it('blocks editing while the draft is saving', async () => {
        const { component, fixture, quickService, mealManageFacade } = await setupComponentAsync([createRecipeDraftItem()]);
        quickService.isSaving.set(true);
        component['edit'](requiredItem(quickService.items(), 0));
        fixture.detectChanges();
        await flushPromisesAsync();

        expect(vi.spyOn(TestBed.inject(FdUiDialogService), 'open')).not.toHaveBeenCalled();
        expect(mealManageFacade.prepareRecipeItemAsync).not.toHaveBeenCalled();
        expect((fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.quick-meal__item-action button')?.disabled).toBe(
            true,
        );
    });
});

describe('QuickMealDrawerComponent native draft controls', () => {
    it('makes the collapsed preview inert and reopens it when the first item arrives', async () => {
        const { fixture, quickService } = await setupComponentAsync([]);
        fixture.componentRef.setInput('forceShow', true);
        fixture.componentRef.setInput('layout', 'inline');
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const body = host.querySelector('.quick-meal__body');
        expect(host.querySelector('.quick-meal--inline.fd-ui-card-surface--widget[role="region"]')).toBeInstanceOf(HTMLDivElement);
        expect(host.querySelector('.quick-meal--inline [aria-live="polite"]')).not.toBeNull();
        expect(host.textContent).toContain('QUICK_MEAL.PREVIEW_EMPTY');

        const collapse = quickAction(host, 'QUICK_MEAL.COLLAPSE');
        expect(collapse.getAttribute('aria-expanded')).toBe('true');
        expect(body?.id).toBeTruthy();
        expect(collapse.getAttribute('aria-controls')).toBe(body?.id);
        collapse.click();
        fixture.detectChanges();
        expect(body?.getAttribute('aria-hidden')).toBe('true');
        expect(body?.hasAttribute('inert')).toBe(true);
        const expand = quickAction(host, 'QUICK_MEAL.EXPAND');
        expect(expand.getAttribute('aria-expanded')).toBe('false');
        expect(expand.getAttribute('aria-controls')).toBe(body?.id);

        quickService.items.set([{ key: 'product-product-1', type: 'product', product, amount: PRODUCT_AMOUNT }]);
        fixture.detectChanges();
        expect(body?.getAttribute('aria-hidden')).toBe('false');
        expect(body?.hasAttribute('inert')).toBe(false);
        expect(quickAction(host, 'QUICK_MEAL.COLLAPSE').getAttribute('aria-expanded')).toBe('true');
        expect(host.querySelector('.quick-meal__name')?.textContent).toBe(product.name);
        expect(host.textContent).not.toContain('QUICK_MEAL.PREVIEW_EMPTY');
    });

    it('updates a native meal type and comment, then saves through the drawer action', async () => {
        const { fixture, quickService } = await setupComponentAsync([createRecipeDraftItem()]);
        if (Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView') === undefined) {
            Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
            onTestFinished(() => {
                Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
            });
        }
        quickService.updateDetails.mockImplementation((changes: Partial<QuickMealDetails>) => {
            quickService.details.update(current => ({ ...current, ...changes }));
        });
        const host = fixture.nativeElement as HTMLElement;
        host.querySelector<HTMLButtonElement>('button[aria-haspopup="listbox"]')?.click();
        fixture.detectChanges();
        const dinnerOption = Array.from(document.querySelectorAll<HTMLButtonElement>('button[role="option"]')).find(
            option => option.textContent.trim() === 'MEAL_TYPES.DINNER',
        );
        if (dinnerOption === undefined) {
            throw new Error('Expected the Dinner option in the meal type selector');
        }
        dinnerOption.click();
        fixture.detectChanges();
        expect(quickService.updateDetails).toHaveBeenCalledWith({ mealType: 'DINNER' });
        expect(host.querySelector('button[aria-haspopup="listbox"]')?.textContent).toContain('MEAL_TYPES.DINNER');

        const openDetails = quickAction(host, 'MEAL_DETAILS.ADD');
        expect(openDetails.getAttribute('aria-expanded')).toBe('false');
        openDetails.click();
        fixture.detectChanges();
        const comment = host.querySelector<HTMLTextAreaElement>('fd-meal-details-fields textarea');
        if (comment === null) {
            throw new Error('Expected the meal comment field in the expanded details');
        }
        expect(comment.maxLength).toBe(MEAL_MANAGE_COMMENT_LIMIT);
        comment.value = 'Dinner after the walk';
        comment.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        expect(quickService.updateDetails).toHaveBeenCalledWith({ comment: 'Dinner after the walk' });
        const closeDetails = quickAction(host, 'MEAL_DETAILS.HIDE');
        expect(closeDetails.getAttribute('aria-expanded')).toBe('true');
        closeDetails.click();
        fixture.detectChanges();
        expect(host.querySelector('fd-meal-details-fields')).toBeNull();
        expect(quickAction(host, 'MEAL_DETAILS.ADD').getAttribute('aria-expanded')).toBe('false');
        quickAction(host, 'QUICK_MEAL.SAVE_ARIA').click();

        expect(quickService.details()).toMatchObject({ mealType: 'DINNER', comment: 'Dinner after the walk' });
        expect(quickService.saveDraft).toHaveBeenCalledOnce();
    });
});

describe('QuickMealDrawerComponent discard scope', () => {
    it('skips confirmation if a pending discard handler runs after switching to inline layout', async () => {
        const { component, fixture, quickService } = await setupComponentAsync([createRecipeDraftItem()]);
        fixture.componentRef.setInput('layout', 'inline');
        component['confirmClear']();
        fixture.detectChanges();
        expect(component['shouldRender']()).toBe(false);
        expect(quickService.clear).toHaveBeenCalledOnce();
        expect(quickService.clearWithUndo).not.toHaveBeenCalled();
        expect(quickService.items()).toEqual([]);
    });
    it('clears the inline preview without a confirmation or undo', async () => {
        const { fixture, quickService } = await setupComponentAsync([createRecipeDraftItem()]);
        const open = vi.spyOn(TestBed.inject(FdUiDialogService), 'open');
        fixture.componentRef.setInput('layout', 'inline');
        fixture.detectChanges();
        quickAction(fixture.nativeElement as HTMLElement, 'QUICK_MEAL.CLEAR').click();
        expect(quickService.clear).toHaveBeenCalledOnce();
        expect(quickService.clearWithUndo).not.toHaveBeenCalled();
        expect(open).not.toHaveBeenCalled();
    });

    it('does not clear items added while confirmation was pending', async () => {
        const { fixture, quickService } = await setupComponentAsync([createRecipeDraftItem()]);
        const confirmed = new Subject<boolean>();
        const open = vi.fn().mockReturnValue({ afterClosed: () => confirmed, close: vi.fn() });
        TestBed.inject(FdUiDialogService).open = open;
        const clear = quickAction(fixture.nativeElement as HTMLElement, 'QUICK_MEAL.CLEAR');
        clear.click();
        clear.click();
        expect(open).toHaveBeenCalledOnce();
        quickService.items.set([{ key: 'product-product-1', type: 'product', product, amount: PRODUCT_AMOUNT }]);
        confirmed.next(true);
        confirmed.complete();
        expect(quickService.clearWithUndo).not.toHaveBeenCalled();
        expect(quickService.items()).toMatchObject([{ product }]);
    });
});

it('keeps a pending recipe edit when the user removes a different draft row', async () => {
    const recipeItem = createRecipeDraftItem();
    const productKey = 'product-product-1';
    const { fixture, mealManageFacade, quickService } = await setupComponentAsync([
        recipeItem,
        { key: productKey, type: 'product', product, amount: PRODUCT_AMOUNT },
    ]);
    const preparation = deferRecipeWeight(mealManageFacade);
    const { closed } = mockPendingEditDialog();
    const open = vi.spyOn(TestBed.inject(FdUiDialogService), 'open');
    const host = fixture.nativeElement as HTMLElement;
    const rows = host.querySelectorAll<HTMLElement>('.quick-meal__item');
    expect(rows).toHaveLength(2);
    const edit = quickAction(requiredItem(rows, 0), 'QUICK_MEAL.EDIT_ITEM_NAMED');
    const remove = quickAction(requiredItem(rows, 1), 'QUICK_MEAL.REMOVE_ITEM_NAMED');
    const save = quickAction(host, 'QUICK_MEAL.SAVE_ARIA');

    edit.click();
    fixture.detectChanges();
    expect(mealManageFacade.prepareRecipeItemAsync).toHaveBeenCalledExactlyOnceWith(recipe, RECIPE_SERVINGS);
    expect(save.disabled).toBe(true);
    expect(remove.disabled).toBe(false);

    remove.click();
    fixture.detectChanges();
    expect(quickService.removeItem).toHaveBeenCalledExactlyOnceWith(productKey);
    expect(host.querySelectorAll('.quick-meal__item')).toHaveLength(1);
    expect(host.querySelector('.quick-meal__name')?.textContent).toBe(recipe.name);
    expect(edit.disabled).toBe(true);
    expect(save.disabled).toBe(true);
    expect(open).not.toHaveBeenCalled();

    preparation.next(createPreparedRecipeItem());
    preparation.complete();
    await flushPromisesAsync();
    expect(open).toHaveBeenCalledOnce();
    expect(save.disabled).toBe(true);

    const updatedGrams = (RECIPE_GRAMS * UPDATED_RECIPE_SERVINGS) / RECIPE_SERVINGS;
    closed.next(createRecipeDialogResult(updatedGrams));
    closed.complete();
    await flushPromisesAsync();
    fixture.detectChanges();
    expect(quickService.updateItem).toHaveBeenCalledExactlyOnceWith(recipeItem.key, { ...recipeItem, amount: UPDATED_RECIPE_SERVINGS });
    expect(edit.disabled).toBe(false);
    expect(save.disabled).toBe(false);
});

function quickAction(host: HTMLElement, label: string): HTMLButtonElement {
    const button = host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
    if (button === null) {
        throw new Error(`Expected the quick meal action "${label}"`);
    }
    return button;
}

async function setupComponentAsync(items: QuickMealItem[]): Promise<{
    component: QuickMealDrawerComponent;
    fixture: ComponentFixture<QuickMealDrawerComponent>;
    mealManageFacade: MealManageFacadeMock;
    quickService: QuickMealServiceMock;
}> {
    const quickService = createQuickMealServiceMock(items);
    const mealManageFacade = createMealManageFacadeMock();

    await TestBed.resetTestingModule()
        .configureTestingModule({
            imports: [QuickMealDrawerComponent],
            providers: [
                provideTranslateTesting(),
                { provide: QuickMealService, useValue: quickService },
                { provide: FdUiToastService, useValue: { error: vi.fn() } },
                { provide: MealManageFacade, useValue: mealManageFacade },
                { provide: RecipePortionDialogService, useValue: { openAsync: vi.fn() } },
                { provide: RecipeLookupService, useValue: { getById: vi.fn() } },
                {
                    provide: FdUiDialogService,
                    useValue: {
                        open: vi.fn().mockReturnValue({ afterClosed: () => of(null), close: vi.fn() }),
                    },
                },
            ],
        })
        .compileComponents();

    const fixture = TestBed.createComponent(QuickMealDrawerComponent);
    fixture.detectChanges();

    return {
        component: fixture.componentInstance,
        fixture,
        mealManageFacade,
        quickService,
    };
}

function createQuickMealServiceMock(items: QuickMealItem[]): QuickMealServiceMock {
    const itemSignal = signal(items);
    return {
        addRecipe: vi.fn(),
        addItems: vi.fn(),
        addProductWithUndo: vi.fn(),
        clear: vi.fn(() => {
            itemSignal.set([]);
        }),
        clearWithUndo: vi.fn(() => {
            itemSignal.set([]);
        }),
        undoKind: signal(null),
        undoLast: vi.fn(),
        details: signal({
            date: '2026-05-14',
            time: '08:00',
            comment: '',
            preMealSatietyLevel: DEFAULT_SATIETY_LEVEL,
            postMealSatietyLevel: DEFAULT_SATIETY_LEVEL,
        }),
        hasItems: computed(() => itemSignal().length > 0),
        isSaving: signal(false),
        items: itemSignal,
        removeItem: vi.fn((key: string) => {
            itemSignal.update(current => current.filter(item => item.key !== key));
        }),
        saveDraft: vi.fn(),
        updateDetails: vi.fn(),
        updateItem: vi.fn(),
    };
}

function createMealManageFacadeMock(): MealManageFacadeMock {
    return {
        prepareRecipeItemAsync: vi.fn<MealManageFacade['prepareRecipeItemAsync']>().mockResolvedValue(createPreparedRecipeItem()),
    };
}

async function flushPromisesAsync(): Promise<void> {
    await waitForAsyncTasksAsync();
    await waitForAsyncTasksAsync();
}

function mockEditDialogResult(item: MealManualItemDialogResult | null): void {
    TestBed.inject(FdUiDialogService).open = vi.fn().mockReturnValue({ afterClosed: () => of(item), close: vi.fn() });
}

function createRecipeDraftItem(): QuickMealItem {
    return { key: 'recipe-recipe-1', type: 'recipe', recipe, amount: RECIPE_SERVINGS };
}

function deferRecipeWeight(facade: MealManageFacadeMock): Subject<CommittedMealItemFormValues> {
    const weight = new Subject<CommittedMealItemFormValues>();
    facade.prepareRecipeItemAsync.mockReturnValue(firstValueFrom(weight));
    return weight;
}

function createPreparedRecipeItem(): CommittedMealItemFormValues {
    return createRecipeDialogResult(RECIPE_GRAMS);
}

function mockPendingEditDialog(): {
    closed: Subject<MealManualItemDialogResult | null>;
    close: ReturnType<typeof vi.fn>;
} {
    const closed = new Subject<MealManualItemDialogResult | null>();
    const close = vi.fn(() => {
        closed.next(null);
    });
    TestBed.inject(FdUiDialogService).open = vi.fn().mockReturnValue({ afterClosed: () => closed, close });
    return { closed, close };
}

function createRecipeDialogResult(amount: number): MealManualItemDialogResult {
    return {
        sourceType: MealSourceType.Recipe,
        product: null,
        recipe,
        amount,
        recipeMass: RECIPE_MASS,
    };
}
