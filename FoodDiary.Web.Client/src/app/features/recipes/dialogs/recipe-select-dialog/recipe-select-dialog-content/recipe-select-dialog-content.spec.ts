import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { type Recipe, RecipeVisibility } from '../../../../../shared/models/recipe.data';
import { utcInstant } from '../../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../../shared/models/semantics/entity-id';
import { RecipeSelectDialogContentComponent } from './recipe-select-dialog-content';

describe('RecipeSelectDialogContentComponent', () => {
    it.each([
        { totalCalories: 0, unknownNutrients: [], expected: '0' },
        { totalCalories: 0, unknownNutrients: ['caloriesPerBase'], expected: '—' },
        { totalCalories: 240, unknownNutrients: ['calories'], expected: '—' },
    ])(
        'shows $expected for a recipe with $totalCalories calories and missing $unknownNutrients',
        ({ totalCalories, unknownNutrients, expected }) => {
            const recipe = { ...createRecipe(), totalCalories, unknownNutrients };
            const { fixture } = setupComponent([{ recipe, imageUrl: undefined }]);
            expect(getText(fixture)).toContain(`${expected} SHARED.NUTRIENTS_SUMMARY.KKAL`);
        },
    );

    it('renders recipe rows and emits selected recipe', () => {
        const recipe = createRecipe();
        const { component, fixture } = setupComponent([{ recipe, imageUrl: undefined }]);
        const selected: Recipe[] = [];
        component['recipeSelected'].subscribe(value => {
            selected.push(value);
        });

        const button = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.recipe-select__item');
        button?.click();

        expect(getText(fixture)).toContain('Recipe');
        expect(selected).toEqual([recipe]);
    });

    it('renders no-results state when loaded list is empty', () => {
        const { fixture } = setupComponent([]);

        expect(getText(fixture)).toContain('RECIPE_SELECT_DIALOG.NO_RECIPES_FOUND');
    });

    it('keeps each recipe choice as one keyboard control without focusable descendants', () => {
        const { fixture } = setupComponent([{ recipe: createRecipe(), imageUrl: undefined }]);
        const row = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.recipe-select__item');

        expect(row).not.toBeNull();
        expect(row?.querySelector('button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])')).toBeNull();
    });

    it('renders loader while loading', () => {
        const { fixture } = setupComponent([], true);

        expect((fixture.nativeElement as HTMLElement).querySelector('.recipe-select__loader')).not.toBeNull();
    });
});

function setupComponent(
    items: ReadonlyArray<{ recipe: Recipe; imageUrl: string | undefined }>,
    isLoading = false,
): { component: RecipeSelectDialogContentComponent; fixture: ComponentFixture<RecipeSelectDialogContentComponent> } {
    TestBed.configureTestingModule({
        imports: [RecipeSelectDialogContentComponent],
        providers: [provideTranslateTesting()],
    });

    const fixture = TestBed.createComponent(RecipeSelectDialogContentComponent);
    fixture.componentRef.setInput('items', items);
    fixture.componentRef.setInput('isLoading', isLoading);
    fixture.detectChanges();

    return { component: fixture.componentInstance, fixture };
}

function getText(fixture: ComponentFixture<RecipeSelectDialogContentComponent>): string {
    return (fixture.nativeElement as HTMLElement).textContent;
}

function createRecipe(): Recipe {
    return {
        id: entityId<'recipe'>('recipe-1'),
        name: 'Recipe',
        category: 'main_courses',
        totalCalories: 240,
        servings: 2,
        visibility: RecipeVisibility.Private,
        usageCount: 0,
        createdAt: utcInstant('2026-01-01T00:00:00Z'),
        isOwnedByCurrentUser: true,
        isNutritionAutoCalculated: true,
        steps: [],
    };
}
