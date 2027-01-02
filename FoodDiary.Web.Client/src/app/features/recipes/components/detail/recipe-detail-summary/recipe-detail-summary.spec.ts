import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { type Recipe, RecipeVisibility } from '../../../../../shared/models/recipe.data';
import { utcInstant } from '../../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../../shared/models/semantics/entity-id';
import { resolveServingsUnitKey } from '../../../lib/recipe-servings.utils';
import { buildRecipeDetailViewModel } from '../recipe-detail-lib/recipe-detail-nutrition.mapper';
import { RecipeDetailSummaryComponent } from './recipe-detail-summary';

const RECIPE_CALORIES = 240;
const TOTAL_TIME_MINUTES = 45;
const QUALITY_SCORE_GREEN = 90;
const PROTEIN_VALUE = 20;

describe('RecipeDetailSummaryComponent', () => {
    it('derives quality hint from quality grade', () => {
        const { component } = setupComponent();

        expect(component['qualityHintKey']()).toBe('QUALITY.GREEN');
    });

    it('renders per-serving summary and nutrition details', () => {
        const { fixture } = setupComponent();
        const text = getText(fixture);

        expect(text).toContain(RECIPE_CALORIES.toString());
        expect(text).toContain(PROTEIN_VALUE.toString());
        expect(text).toContain(TOTAL_TIME_MINUTES.toString());
        expect(text).toContain('RECIPE_DETAIL.PER_SERVING');
        expect(text).toContain('RECIPE_DETAIL.SUMMARY.CALORIES_PER_SERVING');
        expect(text).not.toContain('RECIPE_DETAIL.SUMMARY.SERVINGS_ONE');
    });
    it('shows unknown quantities as dashes and keeps real zero values in both views', () => {
        const { fixture } = setupComponent();
        const recipe = { ...createRecipe(), totalFats: 0, unknownNutrients: ['caloriesPerBase', 'proteins'], missingIngredientCount: 1 };
        fixture.componentRef.setInput('recipe', recipe);
        fixture.componentRef.setInput('detail', buildRecipeDetailViewModel(recipe, 'unknown'));
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('.recipe-summary__kcal')?.textContent).toBe('—');
        expect(host.querySelector('.protein')?.parentElement?.textContent).toContain('—');
        expect(host.querySelector('.fat')?.parentElement?.textContent).toContain('0 GENERAL.UNITS.G');
        expect(host.querySelector('details dd')?.textContent.trim()).toBe('—');
        expect(host.textContent).not.toContain(PROTEIN_VALUE.toString());
    });
});

describe('resolveServingsUnitKey', () => {
    /* eslint-disable @typescript-eslint/no-magic-numbers -- The table covers Russian pluralization boundaries. */
    it.each([
        [1, 'SERVINGS_ONE'],
        [2, 'SERVINGS_FEW'],
        [4, 'SERVINGS_FEW'],
        [5, 'SERVINGS_MANY'],
        [11, 'SERVINGS_MANY'],
        [21, 'SERVINGS_ONE'],
        [22, 'SERVINGS_FEW'],
        [25, 'SERVINGS_MANY'],
    ])('selects the correct plural form for %i servings', (count, suffix) => {
        expect(resolveServingsUnitKey(count)).toBe(`RECIPE_DETAIL.SUMMARY.${suffix}`);
    });
    /* eslint-enable @typescript-eslint/no-magic-numbers -- Re-enable the rule after the boundary table. */
});

function setupComponent(): { fixture: ComponentFixture<RecipeDetailSummaryComponent>; component: RecipeDetailSummaryComponent } {
    TestBed.configureTestingModule({
        imports: [RecipeDetailSummaryComponent],
        providers: [provideTranslateTesting()],
    });

    const fixture = TestBed.createComponent(RecipeDetailSummaryComponent);
    const recipe = createRecipe();
    fixture.componentRef.setInput('recipe', recipe);
    fixture.componentRef.setInput('detail', buildRecipeDetailViewModel(recipe, 'unknown'));
    fixture.detectChanges();

    return { fixture, component: fixture.componentInstance };
}

function getText(fixture: ComponentFixture<RecipeDetailSummaryComponent>): string {
    return (fixture.nativeElement as HTMLElement).textContent;
}

function createRecipe(): Recipe {
    return {
        id: entityId<'recipe'>('recipe-1'),
        name: 'Recipe',
        servings: 1,
        qualityGrade: 'green',
        qualityScore: QUALITY_SCORE_GREEN,
        totalCalories: RECIPE_CALORIES,
        totalProteins: PROTEIN_VALUE,
        cookTime: TOTAL_TIME_MINUTES,
        visibility: RecipeVisibility.Private,
        usageCount: 0,
        createdAt: utcInstant('2026-01-01T00:00:00Z'),
        isOwnedByCurrentUser: true,
        isNutritionAutoCalculated: true,
        steps: [],
    };
}
