import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiImagePreviewDialogComponent } from 'fd-ui-kit/image-preview-dialog/fd-ui-image-preview-dialog';
import { firstValueFrom } from 'rxjs';
import { assert, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { type Recipe, RecipeVisibility } from '../../../../../shared/models/recipe.data';
import { recipeIngredientFromStored } from '../../../../../shared/models/recipe-ingredient';
import { utcInstant } from '../../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../../shared/models/semantics/entity-id';
import { RecipeCookModeComponent } from './recipe-cook-mode';

describe('RecipeCookModeComponent step photos', () => {
    it('opens the selected step photo with the entire gallery and clears photos when advancing', () => {
        const recipe = createRecipe();
        requiredItem(recipe.steps, 0).images = [
            { imageAssetId: 'photo-1', imageUrl: '/first.jpg' },
            { imageAssetId: 'photo-2', imageUrl: '/second.jpg' },
        ];
        const { fixture, open } = setupComponent(recipe);
        const root = fixture.nativeElement as HTMLElement;
        const photos = root.querySelectorAll<HTMLButtonElement>('.recipe-cook-mode__photo');
        expect(photos).toHaveLength(2);
        const gallery = root.querySelector('.recipe-cook-mode__photos');
        assert.instanceOf(gallery, HTMLElement);
        expect(gallery.hidden).toBe(false);
        requiredItem(photos, 1).click();
        expect(open).toHaveBeenCalledExactlyOnceWith(FdUiImagePreviewDialogComponent, {
            size: 'lg',
            data: { collageImages: [{ url: '/first.jpg' }, { url: '/second.jpg' }], initialIndex: 1 },
        });
        const next = root.querySelector<HTMLButtonElement>('.recipe-cook-mode__actions fd-ui-button:last-child button');
        assert.instanceOf(next, HTMLButtonElement);
        expect(next.disabled).toBe(false);
        next.click();
        fixture.detectChanges();
        expect(root.querySelector('.recipe-cook-mode__instruction')?.textContent).toContain('Bake');
        expect(root.querySelectorAll('.recipe-cook-mode__photo')).toHaveLength(0);
        expect(gallery.hidden).toBe(true);
        const back = root.querySelector('.recipe-cook-mode__actions fd-ui-button:first-child button');
        assert.instanceOf(back, HTMLButtonElement);
        back.click();
        fixture.detectChanges();
        expect(gallery.hidden).toBe(false);
        expect(root.querySelectorAll('.recipe-cook-mode__photo')).toHaveLength(2);
    });

    it('retains the legacy step photo when no gallery was stored', () => {
        const recipe = createRecipe();
        requiredItem(recipe.steps, 0).images = [];
        requiredItem(recipe.steps, 0).imageUrl = '/legacy.jpg';
        const { fixture, open } = setupComponent(recipe);
        const photo = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.recipe-cook-mode__photo');
        expect(photo?.querySelector('img')?.getAttribute('src')).toBe('/legacy.jpg');
        photo?.click();
        expect(open).toHaveBeenCalledExactlyOnceWith(FdUiImagePreviewDialogComponent, {
            size: 'lg',
            data: { collageImages: [{ url: '/legacy.jpg' }], initialIndex: 0 },
        });
    });
});

describe('RecipeCookModeComponent', () => {
    it('steps through recipe instructions', () => {
        const { component, fixture } = setupComponent(createRecipe());

        expect(component['currentStep']()?.instruction).toBe('Mix');
        expect(component['canGoBack']()).toBe(false);
        expect(component['canGoNext']()).toBe(true);

        component['nextStep']();
        fixture.detectChanges();

        expect(component['currentStep']()?.instruction).toBe('Bake');
        expect(component['canGoBack']()).toBe(true);
        expect(component['canGoNext']()).toBe(false);
        expect(component['stepDone']()).toBe(false);
    });

    it('removes the ingredient section for a step without ingredients', () => {
        const { component, fixture } = setupComponent(createRecipe());
        expect((fixture.nativeElement as HTMLElement).querySelector('.recipe-cook-mode__ingredients')).not.toBeNull();
        component['nextStep']();
        fixture.detectChanges();
        expect((fixture.nativeElement as HTMLElement).querySelector('.recipe-cook-mode__ingredients')).toBeNull();
    });

    it('shows portions for a nested recipe', () => {
        const recipe = createRecipe();
        requiredItem(recipe.steps, 0).ingredients = [
            recipeIngredientFromStored({ id: 'nested', nestedRecipeId: 'recipe-2', nestedRecipeName: 'Sauce', amount: 0.5 }),
        ];
        const { component } = setupComponent(recipe);
        expect(requiredItem(component['ingredients'](), 0).unitKey).toBe('RECIPE_DETAIL.SUMMARY.SERVINGS_FEW');
    });

    it('builds current-step ingredient views', () => {
        const recipe = createRecipe();
        const { component, fixture } = setupComponent(recipe);

        expect(component['ingredients']()).toEqual([
            {
                name: 'Flour',
                amount: 100,
                unitKey: 'GENERAL.UNITS.G',
            },
        ]);
        expect((fixture.nativeElement as HTMLElement).querySelector('.recipe-cook-mode__ingredient-row')?.textContent).toContain('Flour');
        expect(requiredItem(requiredItem(recipe.steps, 0).ingredients, 0).productName).toBe('flour');
    });
});

function setupComponent(recipe: Recipe): {
    component: RecipeCookModeComponent;
    fixture: ComponentFixture<RecipeCookModeComponent>;
    open: ReturnType<typeof vi.fn>;
} {
    const open = vi.fn();
    TestBed.configureTestingModule({
        imports: [RecipeCookModeComponent],
        providers: [provideTranslateTesting(), { provide: FdUiDialogService, useValue: { open } }],
    });

    const fixture = TestBed.createComponent(RecipeCookModeComponent);
    fixture.componentRef.setInput('recipe', recipe);
    fixture.detectChanges();

    return { component: fixture.componentInstance, fixture, open };
}

function createRecipe(): Recipe {
    return {
        id: entityId<'recipe'>('recipe-1'),
        name: 'Cake',
        description: null,
        comment: null,
        category: null,
        imageUrl: null,
        imageAssetId: null,
        prepTime: null,
        cookTime: null,
        servings: 4,
        visibility: RecipeVisibility.Public,
        usageCount: 0,
        createdAt: utcInstant('2026-01-01T00:00:00Z'),
        isOwnedByCurrentUser: true,
        totalCalories: null,
        totalProteins: null,
        totalFats: null,
        totalCarbs: null,
        totalFiber: null,
        totalAlcohol: null,
        isNutritionAutoCalculated: true,
        steps: [
            {
                id: 'step-1',
                stepNumber: 1,
                title: null,
                instruction: 'Mix',
                imageUrl: null,
                imageAssetId: null,
                ingredients: [
                    recipeIngredientFromStored({
                        id: 'ingredient-1',
                        amount: 100,
                        productId: 'product-1',
                        productName: 'flour',
                        productBaseUnit: 'G',
                    }),
                ],
            },
            {
                id: 'step-2',
                stepNumber: 2,
                title: null,
                instruction: 'Bake',
                imageUrl: null,
                imageAssetId: null,
                ingredients: [],
            },
        ],
    };
}

it('keeps free-form ingredient quantities as written while navigating cooking steps', () => {
    const recipe = createRecipe();
    const halfServing = 0.5;
    requiredItem(recipe.steps, 0).ingredients = [
        recipeIngredientFromStored({ id: 'salt', textName: 'salt', amountText: 'to taste', amount: 0 }),
        recipeIngredientFromStored({ id: 'basil', textName: 'fresh basil', amount: 0 }),
        recipeIngredientFromStored({ id: 'sauce', nestedRecipeId: 'sauce', nestedRecipeName: 'Sauce', amount: halfServing }),
    ];
    const { fixture } = setupComponent(recipe);
    const root = fixture.nativeElement as HTMLElement;
    const [previous, next] = root.querySelectorAll<HTMLButtonElement>('.recipe-cook-mode__actions button');
    assert.isDefined(previous);
    assert.isDefined(next);
    const ingredientAmounts = (): string[] =>
        Array.from(root.querySelectorAll('.recipe-cook-mode__ingredient-row strong'), amount => amount.textContent.trim());

    expect(previous.disabled).toBe(true);
    expect(next.disabled).toBe(false);
    expect(Array.from(root.querySelectorAll('.recipe-cook-mode__ingredient-row span'), name => name.textContent.trim())).toEqual([
        'Salt',
        'Fresh basil',
        'Sauce',
    ]);
    expect(ingredientAmounts()).toEqual(['to taste', '', '0.5 RECIPE_DETAIL.SUMMARY.SERVINGS_FEW']);

    next.click();
    fixture.detectChanges();

    expect(root.querySelector('.recipe-cook-mode__instruction')?.textContent.trim()).toBe('Bake');
    expect(root.querySelector('.recipe-cook-mode__ingredients')).toBeNull();
    expect(previous.disabled).toBe(false);
    expect(next.disabled).toBe(true);

    previous.click();
    fixture.detectChanges();

    expect(root.querySelector('.recipe-cook-mode__instruction')?.textContent.trim()).toBe('Mix');
    expect(ingredientAmounts()).toEqual(['to taste', '', '0.5 RECIPE_DETAIL.SUMMARY.SERVINGS_FEW']);
});

it('localizes fractional linked servings while retaining the authored free-form amount', async () => {
    const recipe = createRecipe();
    const halfServing = 0.5;
    const writtenAmount = '1/2 ч. л.';
    requiredItem(recipe.steps, 0).ingredients = [
        recipeIngredientFromStored({ id: 'sauce', nestedRecipeId: 'sauce', nestedRecipeName: 'Sauce', amount: halfServing }),
        recipeIngredientFromStored({ id: 'salt', textName: 'Salt', amountText: writtenAmount, amount: 0 }),
    ];
    const { fixture } = setupComponent(recipe);
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', { RECIPE_DETAIL: { SUMMARY: { SERVINGS_FEW: 'servings' } } });
    translate.setTranslation('ru', { RECIPE_DETAIL: { SUMMARY: { SERVINGS_FEW: 'порции' } } });
    const root = fixture.nativeElement as HTMLElement;
    const amounts = (): string[] =>
        Array.from(root.querySelectorAll('.recipe-cook-mode__ingredient-row strong'), amount => amount.textContent.trim());

    await firstValueFrom(translate.use('en'));
    fixture.detectChanges();
    expect(amounts()).toEqual(['0.5 servings', writtenAmount]);

    await firstValueFrom(translate.use('ru'));
    fixture.detectChanges();
    expect(amounts()).toEqual(['0,5 порции', writtenAmount]);
});

describe('RecipeCookModeComponent boundaries', () => {
    it('handles a recipe without instructions without allowing navigation', () => {
        const { component } = setupComponent({ ...createRecipe(), steps: [] });
        component['previousStep']();
        component['nextStep']();
        expect(component['currentStep']()).toBeNull();
        expect(component['ingredients']()).toEqual([]);
        expect(component['stepDone']()).toBe(false);
    });

    it('sorts steps without mutating the recipe and does not move beyond boundaries', () => {
        const recipe = createRecipe();
        recipe.steps.reverse();
        const { component } = setupComponent(recipe);
        expect(requiredItem(recipe.steps, 0).instruction).toBe('Bake');
        expect(component['currentStep']()?.instruction).toBe('Mix');
        component['previousStep']();
        expect(component['currentStepIndex']()).toBe(0);
        component['nextStep']();
        component['nextStep']();
        expect(component['currentStepIndex']()).toBe(1);
        component['previousStep']();
        expect(component['currentStepIndex']()).toBe(0);
    });

    it('uses nested recipe names and omits unknown measurement units', () => {
        const recipe = createRecipe();
        requiredItem(recipe.steps, 0).ingredients = [
            recipeIngredientFromStored({
                ...requiredItem(requiredItem(recipe.steps, 0).ingredients, 0),
                productName: null,
                nestedRecipeName: 'Sauce',
                productBaseUnit: null,
            }),
        ];
        const { component } = setupComponent(recipe);
        expect(component['ingredients']()[0]).toMatchObject({ name: 'Sauce', unitKey: '' });
    });
});
