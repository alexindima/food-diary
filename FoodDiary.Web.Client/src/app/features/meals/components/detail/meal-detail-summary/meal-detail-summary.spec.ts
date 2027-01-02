import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TranslateService } from '@ngx-translate/core';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import type { Meal } from '../../../../../shared/models/meal.data';
import { utcInstant } from '../../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../../shared/models/semantics/entity-id';
import { MealDetailItemPreviewComponent } from '../meal-detail-item-preview/meal-detail-item-preview';
import { MEAL_DETAIL_DEFAULT_QUALITY_GRADE } from '../meal-detail-lib/meal-detail.config';
import type { MealDetailItemPreview, MealMacroBlock, MealSatietyMeta } from '../meal-detail-lib/meal-detail.types';
import { MealDetailSummaryComponent } from './meal-detail-summary';

const QUALITY_SCORE = 73;
const DEFAULT_TOTAL_CALORIES = 500;
const DEFAULT_UNKNOWN_QUALITY_SCORE = 50;

describe('MealDetailSummaryComponent', () => {
    it('hides unknown totals, retains custom macros and requires a complete grade', async () => {
        const { component, fixture } = await setupComponentAsync({
            meal: createMeal({ qualityScore: QUALITY_SCORE, qualityGrade: null, unknownNutrients: ['caloriesPerBase', 'proteinsPerBase'] }),
            macroSummaryBlocks: ['GENERAL.NUTRIENTS.PROTEIN', 'OTHER'].map(labelKey => ({
                labelKey,
                value: QUALITY_SCORE,
                unitKey: 'GENERAL.UNITS.G',
                color: '#111',
                percent: 40,
            })),
        });
        fixture.detectChanges();
        expect(component['calories']()).toBeNull();
        expect(component['shownMacros']().map(row => row.value)).toEqual([null, QUALITY_SCORE]);
        expect(component['showQuality']()).toBe(false);
    });
});

describe('Meal detail summary display', () => {
    it('updates calories, macros and item amounts when the language changes', async () => {
        const values = { calories: 1234, protein: 6.5, amount: 50.5 };
        const { fixture } = await setupComponentAsync({
            meal: createMeal({ totalCalories: values.calories }),
            macroSummaryBlocks: [
                { labelKey: 'NUTRIENTS.PROTEINS', value: values.protein, unitKey: 'GENERAL.UNITS.G', color: '#111', percent: 40 },
            ],
            itemPreview: [{ name: 'Oats', amount: values.amount, unitKey: 'PRODUCT_AMOUNT_UNITS.G', unitText: null }],
        });
        const translate = TestBed.inject(TranslateService);
        translate.use('en');
        fixture.detectChanges();
        expect(getFixtureText(fixture)).toContain('1,234');
        expect(getFixtureText(fixture)).toContain('6.5');
        expect(getFixtureText(fixture)).toContain('50.5');

        translate.use('ru');
        fixture.detectChanges();
        expect(getFixtureText(fixture)).toContain('1\u00A0234');
        expect(getFixtureText(fixture)).toContain('6,5');
        expect(getFixtureText(fixture)).toContain('50,5');
    });

    it('should compute calories and quality hint from meal', async () => {
        const { component, fixture } = await setupComponentAsync({
            meal: createMeal({ qualityScore: QUALITY_SCORE, qualityGrade: 'green' }),
        });

        fixture.detectChanges();

        expect(component['calories']()).toBe(DEFAULT_TOTAL_CALORIES);
        expect(component['qualityScore']()).toBe(QUALITY_SCORE);
        expect(component['qualityGrade']()).toBe('green');
        expect(component['qualityHintKey']()).toBe('QUALITY.GREEN');
    });

    it('should fall back quality grade and normalize missing quality score', async () => {
        const { component, fixture } = await setupComponentAsync({
            meal: createMeal({ qualityScore: null, qualityGrade: null }),
        });

        fixture.detectChanges();

        expect(component['qualityGrade']()).toBe(MEAL_DETAIL_DEFAULT_QUALITY_GRADE);
        expect(component['qualityScore']()).toBe(DEFAULT_UNKNOWN_QUALITY_SCORE);
        expect(component['qualityHintKey']()).toBe(`QUALITY.${MEAL_DETAIL_DEFAULT_QUALITY_GRADE.toUpperCase()}`);
    });

    it('should render macros, satiety metadata and comment', async () => {
        const { fixture } = await setupComponentAsync({
            meal: createMeal({ comment: 'Late lunch', preMealSatietyLevel: 3, postMealSatietyLevel: 7 }),
            macroSummaryBlocks: [
                { labelKey: 'NUTRIENTS.PROTEINS', value: 30, unitKey: 'GENERAL.UNITS.GRAM_SHORT', color: '#111', percent: 40 },
            ],
            preMealSatietyMeta: { emoji: '3', title: 'Hungry', description: 'Needs food' },
            postMealSatietyMeta: { emoji: '7', title: 'Full', description: 'Comfortable' },
        });

        fixture.detectChanges();

        const text = getFixtureText(fixture);
        expect(text).toContain('NUTRIENTS.PROTEINS');
        expect(text).toContain('Hungry');
        expect(text).toContain('Full');
        expect(text).toContain('Late lunch');
    });

    it('should pass item preview inputs and emit preview toggle', async () => {
        const itemPreview = createItemPreview();
        const { component, fixture } = await setupComponentAsync({ itemPreview, isItemPreviewExpanded: true });
        const toggleSpy = vi.fn();
        component['itemPreviewExpandedToggle'].subscribe(toggleSpy);

        fixture.detectChanges();
        const preview = fixture.debugElement.query(By.directive(MealDetailItemPreviewComponent))
            .componentInstance as MealDetailItemPreviewComponent;
        preview.itemPreviewExpandedToggle.emit();

        expect(preview.items()).toEqual(itemPreview);
        expect(preview.isItemPreviewExpanded()).toBe(true);
        expect(toggleSpy).toHaveBeenCalledOnce();
    });
});

async function setupComponentAsync(
    overrides: Partial<{
        meal: Meal;
        isItemPreviewExpanded: boolean;
        itemPreview: readonly MealDetailItemPreview[];
        macroSummaryBlocks: readonly MealMacroBlock[];
        postMealSatietyMeta: MealSatietyMeta;
        preMealSatietyMeta: MealSatietyMeta;
    }> = {},
): Promise<{
    component: MealDetailSummaryComponent;
    fixture: ComponentFixture<MealDetailSummaryComponent>;
}> {
    await TestBed.resetTestingModule()
        .configureTestingModule({
            imports: [MealDetailSummaryComponent],
            providers: [provideTranslateTesting()],
        })
        .compileComponents();

    const fixture = TestBed.createComponent(MealDetailSummaryComponent);
    fixture.componentRef.setInput('meal', overrides.meal ?? createMeal());
    fixture.componentRef.setInput('macroSummaryBlocks', overrides.macroSummaryBlocks ?? []);
    fixture.componentRef.setInput('preMealSatietyMeta', overrides.preMealSatietyMeta ?? createSatietyMeta('Before'));
    fixture.componentRef.setInput('postMealSatietyMeta', overrides.postMealSatietyMeta ?? createSatietyMeta('After'));
    fixture.componentRef.setInput('itemPreview', overrides.itemPreview ?? createItemPreview());
    fixture.componentRef.setInput('isItemPreviewExpanded', overrides.isItemPreviewExpanded ?? false);

    return {
        component: fixture.componentInstance,
        fixture,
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
        totalCalories: DEFAULT_TOTAL_CALORIES,
        totalProteins: 30,
        totalFats: 20,
        totalCarbs: 50,
        totalFiber: 5,
        totalAlcohol: 0,
        isNutritionAutoCalculated: true,
        preMealSatietyLevel: null,
        postMealSatietyLevel: null,
        qualityScore: QUALITY_SCORE,
        qualityGrade: 'yellow',
        items: [],
        aiSessions: [],
        ...overrides,
    };
}

function getFixtureText(fixture: ComponentFixture<MealDetailSummaryComponent>): string {
    const host = fixture.nativeElement as HTMLElement;
    return host.textContent;
}

function createSatietyMeta(title: string): MealSatietyMeta {
    return {
        emoji: '5',
        title,
        description: `${title} description`,
    };
}

function createItemPreview(): MealDetailItemPreview[] {
    return [{ name: 'Chicken', amount: 100, unitKey: 'PRODUCT_AMOUNT_UNITS.G', unitText: null }];
}
