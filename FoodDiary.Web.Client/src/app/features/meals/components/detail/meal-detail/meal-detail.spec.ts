import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { firstValueFrom, of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { type Meal, MealSourceType } from '../../../../../shared/models/meal.data';
import { MeasurementUnit, type Product, ProductVisibility } from '../../../../../shared/models/product.data';
import { utcInstant } from '../../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../../shared/models/semantics/entity-id';
import { productQuantityFromStored } from '../../../../../shared/models/semantics/meal-quantity';
import { MealDetailComponent } from './meal-detail';

const BASE_AMOUNT = 100;
const DISPLAY_AMOUNT = 180;
const TOTAL_CALORIES = 500;
const TOTAL_PROTEINS = 30;
const TOTAL_FATS = 20;
const TOTAL_CARBS = 50;
const TOTAL_FIBER = 5;
const EXPECTED_SUMMARY_COUNT = 4;
const TOTAL_ALCOHOL = 2.5;
const EXPECTED_MACRO_BLOCK_COUNT = 5;
const SECOND_ITEM_AMOUNT = 120;
const THIRD_ITEM_AMOUNT = 140;

const createProduct = (id: string, name: string): Product => ({
    id: entityId<'product'>(id),
    name,
    baseUnit: MeasurementUnit.G,
    baseAmount: BASE_AMOUNT,
    defaultPortionAmount: BASE_AMOUNT,
    caloriesPerBase: 0,
    proteinsPerBase: 0,
    fatsPerBase: 0,
    carbsPerBase: 0,
    fiberPerBase: 0,
    alcoholPerBase: 0,
    usageCount: 0,
    visibility: ProductVisibility.Private,
    createdAt: new Date('2026-05-06T00:00:00Z'),
    isOwnedByCurrentUser: true,
    qualityScore: 0,
    qualityGrade: 'green',
});

const mockMeal: Meal = {
    id: entityId<'meal'>('1'),
    date: utcInstant('2024-03-15T08:30:00Z'),
    mealType: 'breakfast',
    comment: null,
    imageUrl: null,
    imageAssetId: null,
    totalCalories: TOTAL_CALORIES,
    totalProteins: TOTAL_PROTEINS,
    totalFats: TOTAL_FATS,
    totalCarbs: TOTAL_CARBS,
    totalFiber: TOTAL_FIBER,
    totalAlcohol: 0,
    isNutritionAutoCalculated: true,
    preMealSatietyLevel: null,
    postMealSatietyLevel: null,
    items: [],
    aiSessions: [],
};

let component: MealDetailComponent;
let fixture: ComponentFixture<MealDetailComponent>;

const mockDialogRef = {
    close: vi.fn(),
};

const mockConfirmDialogRef = {
    afterClosed: vi.fn().mockReturnValue(of(true)),
};

const mockFdDialogService = {
    open: vi.fn().mockReturnValue(mockConfirmDialogRef),
};

async function createComponentAsync(meal: Meal = mockMeal): Promise<MealDetailComponent> {
    await TestBed.resetTestingModule()
        .configureTestingModule({
            imports: [MealDetailComponent],
            providers: [
                provideTranslateTesting(),
                { provide: FD_UI_DIALOG_DATA, useValue: meal },
                { provide: FdUiDialogRef, useValue: mockDialogRef },
                { provide: FdUiDialogService, useValue: mockFdDialogService },
            ],
        })
        .compileComponents();

    fixture = TestBed.createComponent(MealDetailComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    return component;
}

beforeEach(async () => {
    vi.clearAllMocks();
    await createComponentAsync();
});

describe('MealDetailComponent summary state', () => {
    it('updates the meal type in an open dialog and omits missing satiety', async () => {
        const host = fixture.nativeElement as HTMLElement;
        const translate = TestBed.inject(TranslateService);
        expect(host.querySelector('.meal-detail__title')?.textContent).toContain('MEAL_TYPES.BREAKFAST');
        expect(host.querySelector('.meal-detail__satiety-value')).toBeNull();
        translate.setTranslation('ru', {
            MEAL_TYPES: { BREAKFAST: 'Завтрак' },
            HUNGER_SCALE: { LEVEL_0: { TITLE: 'Не указано' } },
        });
        await firstValueFrom(translate.use('ru'));
        fixture.detectChanges();

        expect(host.querySelector('.meal-detail__title')?.textContent).toContain('Завтрак');
        expect(host.querySelector('.meal-detail__satiety-value')).toBeNull();
    });

    it('should extract nutrition values from meal', () => {
        expect(component['viewModel']().calories).toBe(TOTAL_CALORIES);
        expect(component['viewModel']().proteins).toBe(TOTAL_PROTEINS);
        expect(component['viewModel']().fats).toBe(TOTAL_FATS);
        expect(component['viewModel']().carbs).toBe(TOTAL_CARBS);
        expect(component['viewModel']().fiber).toBe(TOTAL_FIBER);
        expect(component['viewModel']().alcohol).toBe(0);
    });

    it('should show all core nutrients and omit zero alcohol', () => {
        expect(component['macroSummaryBlocks']()).toHaveLength(EXPECTED_SUMMARY_COUNT);
        expect(component['macroSummaryBlocks']().map(macro => macro.value)).toEqual([TOTAL_PROTEINS, TOTAL_FATS, TOTAL_CARBS, TOTAL_FIBER]);
    });

    it('should retain nonzero alcohol in the single summary', async () => {
        await createComponentAsync({ ...mockMeal, totalAlcohol: TOTAL_ALCOHOL });
        expect(component['macroSummaryBlocks']()).toHaveLength(EXPECTED_MACRO_BLOCK_COUNT);
        expect(component['macroSummaryBlocks']().at(-1)).toMatchObject({
            labelKey: 'GENERAL.NUTRIENTS.ALCOHOL',
            value: TOTAL_ALCOHOL,
        });
    });
});

describe('MealDetailComponent actions', () => {
    it('should close dialog with edit action on onEdit', () => {
        component['onEdit']();

        expect(mockDialogRef.close).toHaveBeenCalledWith(expect.objectContaining({ id: '1', action: 'Edit' }));
    });

    it('should open confirm dialog on delete and close with delete action', () => {
        component['onDelete']();

        expect(mockFdDialogService.open).toHaveBeenCalled();
        expect(mockDialogRef.close).toHaveBeenCalledWith(expect.objectContaining({ id: '1', action: 'Delete' }));
    });

    it('should store the meal data', () => {
        expect(component['meal']).toEqual(mockMeal);
    });

    it('should build an empty item preview', () => {
        expect(component['viewModel']().itemPreview).toEqual([]);
    });
});

describe('MealDetailComponent item previews', () => {
    it('should include ai items in item count and preview', async () => {
        const meal: Meal = {
            ...mockMeal,
            isNutritionAutoCalculated: false,
            items: [
                {
                    id: entityId<'meal-item'>('item-1'),
                    mealId: entityId<'meal'>('1'),
                    amount: productQuantityFromStored(DISPLAY_AMOUNT),
                    sourceType: MealSourceType.Product,
                    product: createProduct('p1', 'Manual item'),
                    recipe: null,
                },
            ],
            aiSessions: [
                {
                    id: 'session-1',
                    mealId: '1',
                    imageAssetId: null,
                    imageUrl: null,
                    recognizedAtUtc: '2026-05-06T19:00:00Z',
                    items: [
                        {
                            id: 'ai-1',
                            sessionId: 'session-1',
                            nameEn: 'AI item',
                            nameLocal: 'ИИ позиция',
                            amount: BASE_AMOUNT,
                            unit: 'ml',
                            calories: 0,
                            proteins: 0,
                            fats: 0,
                            carbs: 0,
                            fiber: 0,
                            alcohol: 0,
                        },
                    ],
                },
            ],
        };

        const customComponent = await createComponentAsync(meal);

        expect(customComponent['viewModel']().itemPreview).toHaveLength(2);
        expect(customComponent['items']()[1]).toMatchObject({ calories: null, grams: null });
        expect(customComponent['viewModel']().itemPreview.map(item => item.name)).toEqual(['Manual item', 'ИИ позиция']);
    });
});

describe('MealDetailComponent macro blocks and expanded preview', () => {
    it('should build macro blocks', () => {
        expect(component['viewModel']().macroBlocks).toHaveLength(EXPECTED_MACRO_BLOCK_COUNT);
        expect(requiredItem(component['viewModel']().macroBlocks, 0).value).toBe(TOTAL_PROTEINS);
        expect(requiredItem(component['viewModel']().macroBlocks, 1).value).toBe(TOTAL_FATS);
        expect(requiredItem(component['viewModel']().macroBlocks, 2).value).toBe(TOTAL_CARBS);
    });

    it('should collapse item preview and expand hidden items', async () => {
        const meal: Meal = {
            ...mockMeal,
            items: [
                {
                    id: entityId<'meal-item'>('item-1'),
                    mealId: entityId<'meal'>('1'),
                    amount: productQuantityFromStored(BASE_AMOUNT),
                    sourceType: MealSourceType.Product,
                    product: createProduct('p1', 'First item'),
                    recipe: null,
                },
                {
                    id: entityId<'meal-item'>('item-2'),
                    mealId: entityId<'meal'>('1'),
                    amount: productQuantityFromStored(SECOND_ITEM_AMOUNT),
                    sourceType: MealSourceType.Product,
                    product: createProduct('p2', 'Second item'),
                    recipe: null,
                },
                {
                    id: entityId<'meal-item'>('item-3'),
                    mealId: entityId<'meal'>('1'),
                    amount: productQuantityFromStored(THIRD_ITEM_AMOUNT),
                    sourceType: MealSourceType.Product,
                    product: createProduct('p3', 'Third item'),
                    recipe: null,
                },
            ],
            aiSessions: [],
        };

        const customComponent = await createComponentAsync(meal);

        expect(
            customComponent['viewModel']()
                .itemPreview.slice(0, 2)
                .map(item => item.name),
        ).toEqual(['First item', 'Second item']);

        customComponent['toggleItemPreviewExpanded']();

        expect(customComponent['isItemPreviewExpanded']()).toBe(true);
    });
});
