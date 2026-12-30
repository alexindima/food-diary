import { DOCUMENT } from '@angular/common';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../../../testing/translate-testing.module';
import { type Recipe, RecipeVisibility } from '../../../../../../shared/models/recipe.data';
import { utcInstant } from '../../../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../../../shared/models/semantics/entity-id';
import { RecipeLibraryCardComponent } from './recipe-library-card';
import { RecipeListResultsComponent } from './recipe-list-results';

describe('RecipeListResultsComponent', () => {
    it('hides both time labels until a duration is known, including in compact view', () => {
        const { fixture } = setupComponent({ recentCount: 0, allCount: 1 });
        const host = fixture.nativeElement as HTMLElement;
        const hiddenTimes = (): HTMLElement[] => Array.from(host.querySelectorAll<HTMLElement>('.time[hidden], .inline-time[hidden]'));
        expect(hiddenTimes()).toHaveLength(2);
        const view = TestBed.inject(DOCUMENT).defaultView;
        for (const label of hiddenTimes()) {
            expect(view?.getComputedStyle(label).display).toBe('none');
        }

        const recipe = { ...createRecipe('recipe-0'), prepTime: 5, cookTime: 10 };
        fixture.componentRef.setInput('allRecipeItems', [{ recipe }]);
        fixture.detectChanges();
        expect(host.querySelector('.time:not([hidden])')?.textContent).toContain('15');
        fixture.componentRef.setInput('compact', true);
        fixture.detectChanges();
        expect(host.querySelector('.inline-time:not([hidden])')?.textContent).toContain('15');
        fixture.componentRef.setInput('allRecipeItems', [{ recipe: { ...recipe, prepTime: 0, cookTime: null } }]);
        fixture.detectChanges();
        expect(hiddenTimes()).toHaveLength(2);
    });

    it('derives visible recipes from recent and all recipe items', () => {
        const { component } = setupComponent({ recentCount: 1, allCount: 0 });

        expect(component['showRecentSection']()).toBe(true);
        expect(component['hasVisibleRecipes']()).toBe(true);
    });

    it('keeps opening and adding independent while retaining the catalogue card', () => {
        const { component, fixture } = setupComponent({ recentCount: 1, allCount: 1 });
        const opened = vi.fn();
        const added = vi.fn();
        component.recipeOpen.subscribe(opened);
        component.recipeAddToMeal.subscribe(added);
        const element = fixture.nativeElement as HTMLElement;
        element.querySelector<HTMLButtonElement>('.recent-recipes__open')?.click();
        expect(opened).toHaveBeenCalledOnce();
        expect(added).not.toHaveBeenCalled();
        element.querySelector<HTMLButtonElement>('.recent-recipes__item fd-ui-button button')?.click();
        expect(added).toHaveBeenCalledOnce();
        expect(opened).toHaveBeenCalledOnce();
        expect(element.querySelectorAll('fd-recipe-library-card')).toHaveLength(1);
    });

    it.each([
        ['mine', 'recipeAdd'],
        ['no-results', 'resetSearch'],
        ['favorites', 'showMine'],
        ['recent', 'showMine'],
    ] as const)('offers a recovery action when %s is empty', (emptyState, event) => {
        const { component, fixture } = setupComponent({ recentCount: 0, allCount: 0, emptyState });
        const action = vi.fn();
        component[event].subscribe(action);
        (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.recipe-empty button')?.click();
        expect(action).toHaveBeenCalledOnce();
    });

    it.each([
        { emptyState: 'mine', visible: 'RECIPE_LIST.EMPTY_TITLE', hidden: 'RECIPE_LIST.NO_RESULTS_TITLE' },
        { emptyState: 'no-results', visible: 'RECIPE_LIST.NO_RESULTS_TITLE', hidden: 'RECIPE_LIST.EMPTY_TITLE' },
    ] as const)('renders only the $emptyState message when the list has no items', ({ emptyState, visible, hidden }) => {
        const { fixture } = setupComponent({ recentCount: 0, allCount: 0, emptyState });
        expect(getText(fixture)).toContain(visible);
        expect(getText(fixture)).not.toContain(hidden);
    });
});

it('offers weight changes for a used recipe and full editing only for an unused recipe', () => {
    TestBed.configureTestingModule({ imports: [RecipeLibraryCardComponent], providers: [provideRouter([]), provideTranslateTesting()] });
    const fixture = TestBed.createComponent(RecipeLibraryCardComponent);
    const owned = { ...createRecipe('editable'), isOwnedByCurrentUser: true, usageCount: 0, cookedWeightGrams: null };
    fixture.componentRef.setInput('recipe', owned);
    expect(fixture.componentInstance['editActions']().map(action => action.label)).toEqual([
        'RECIPE_MANAGE.QUICK_WEIGHT.ADD',
        'RECIPE_LIST.EDIT',
    ]);
    fixture.componentRef.setInput('recipe', { ...owned, usageCount: 1, cookedWeightGrams: 250 });
    expect(fixture.componentInstance['editActions']().map(action => action.label)).toEqual(['RECIPE_MANAGE.QUICK_WEIGHT.EDIT']);
    fixture.componentRef.setInput('recipe', { ...owned, isOwnedByCurrentUser: false });
    expect(fixture.componentInstance['editActions']()).toEqual([]);
});

describe('Recent recipe nutrition in the catalogue', () => {
    it.each([
        { language: 'en', suffix: 'kcal / serving', grouped: '1,234' },
        { language: 'ru', suffix: 'ккал / порция', grouped: '1\u00A0234' },
    ])('distinguishes unknown, zero and known calories in $language', async ({ language, suffix, grouped }) => {
        const { fixture } = setupComponent({ recentCount: 0, allCount: 0 });
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation(language, { RECIPE_LIST: { RECENT_SERVING: `{{calories}} ${suffix}` } }, true);
        await firstValueFrom(translate.use(language));

        const unknown = { ...createRecipe('unknown'), name: 'Uncalculated recipe', totalCalories: null, missingIngredientCount: 1 };
        const zero = { ...createRecipe('zero'), name: 'Zero-calorie recipe', totalCalories: 0 };
        const known = { ...createRecipe('known'), name: 'Calculated recipe', totalCalories: 2468 };
        fixture.componentRef.setInput(
            'recentRecipeItems',
            [unknown, zero, known].map(recipe => ({ recipe, imageUrl: undefined })),
        );
        fixture.detectChanges();

        const host = fixture.nativeElement as HTMLElement;
        const captions = Array.from(host.querySelectorAll('.recent-recipes__copy .fd-ui-meta-text'), element => element.textContent.trim());
        expect(captions).toEqual([`— ${suffix}`, `0 ${suffix}`, `${grouped} ${suffix}`]);
    });
});

describe('Recipe catalog photo preview', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('opens cover and step photos in order and keeps opening recipe details independent', async () => {
        vi.stubGlobal(
            'matchMedia',
            vi.fn(() => ({ matches: false })),
        );
        const cover = { imageAssetId: entityId<'image-asset'>('cover'), imageUrl: '/recipes/cover.jpg' };
        const serving = { imageAssetId: 'serving', imageUrl: '/recipes/serving.jpg' };
        const stepCover = { imageAssetId: 'prep', imageUrl: '/recipes/prep.jpg' };
        const stepPhoto = { imageAssetId: 'mixing', imageUrl: '/recipes/mixing.jpg' };
        const recipe: Recipe = {
            ...createRecipe('recipe-with-photos'),
            visibility: RecipeVisibility.Public,
            name: 'Seasonal salad',
            imageUrl: cover.imageUrl,
            imageAssetId: cover.imageAssetId,
            images: [cover, serving],
            steps: [
                {
                    id: 'mix',
                    stepNumber: 1,
                    instruction: 'Toss the salad.',
                    imageUrl: stepCover.imageUrl,
                    imageAssetId: stepCover.imageAssetId,
                    images: [stepCover, stepPhoto],
                    ingredients: [],
                },
            ],
        };
        const { component, fixture } = setupComponent({ recentCount: 0, allCount: 0 });
        const opened = vi.fn();
        const added = vi.fn();
        component.recipeOpen.subscribe(opened);
        component.recipeAddToMeal.subscribe(added);
        fixture.componentRef.setInput('allRecipeItems', [{ recipe, imageUrl: cover.imageUrl }]);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const thumb = previewControl(host, 'button.preview');
        thumb.click();
        fixture.detectChanges();
        await fixture.whenStable();
        const pageDocument = TestBed.inject(DOCUMENT);
        const dialog = previewControl(pageDocument, 'fd-ui-image-preview-dialog');
        const imageSelector = '.fd-ui-image-preview-dialog__image';
        expect(dialog.querySelector(imageSelector)?.getAttribute('src')).toBe(cover.imageUrl);
        expect(dialog.querySelector(imageSelector)?.getAttribute('alt')).toBe(recipe.name);
        const thumbnails = dialog.querySelectorAll<HTMLButtonElement>('.fd-ui-image-preview-dialog__thumbnail');
        expect(Array.from(thumbnails, thumbnail => thumbnail.querySelector('img')?.getAttribute('src'))).toEqual([
            cover.imageUrl,
            serving.imageUrl,
            stepCover.imageUrl,
            stepPhoto.imageUrl,
        ]);
        requiredItem(thumbnails, 2).click();
        fixture.detectChanges();
        expect(dialog.querySelector(imageSelector)?.getAttribute('src')).toBe(stepCover.imageUrl);
        expect(opened).not.toHaveBeenCalled();
        expect(added).not.toHaveBeenCalled();

        previewControl(dialog, '.fd-ui-dialog__close-button').click();
        fixture.detectChanges();
        await fixture.whenStable();
        expect(pageDocument.querySelector('fd-ui-image-preview-dialog')).toBeNull();
        previewControl(host, 'button.title').click();
        expect(opened).toHaveBeenCalledExactlyOnceWith(recipe);
        expect(added).not.toHaveBeenCalled();
    });
});

function previewControl(root: ParentNode, selector: string): HTMLElement {
    const control = root.querySelector(selector);
    if (!(control instanceof HTMLElement)) {
        throw new Error(`Expected preview control ${selector}`);
    }
    return control;
}

function setupComponent(options: { allCount: number; emptyState?: 'mine' | 'no-results' | 'recent' | 'favorites'; recentCount: number }): {
    component: RecipeListResultsComponent;
    fixture: ComponentFixture<RecipeListResultsComponent>;
} {
    TestBed.configureTestingModule({
        imports: [RecipeListResultsComponent],
        providers: [provideRouter([]), provideTranslateTesting()],
    });

    const fixture = TestBed.createComponent(RecipeListResultsComponent);
    fixture.componentRef.setInput('recentRecipeItems', createRecipeItems(options.recentCount));
    fixture.componentRef.setInput('allRecipeItems', createRecipeItems(options.allCount));

    fixture.componentRef.setInput('emptyState', options.emptyState ?? 'mine');
    fixture.componentRef.setInput('favoriteLoadingIds', new Set<string>());
    fixture.detectChanges();

    return { component: fixture.componentInstance, fixture };
}

function getText(fixture: ComponentFixture<RecipeListResultsComponent>): string {
    return (fixture.nativeElement as HTMLElement).textContent;
}

function createRecipeItems(count: number): Array<{ recipe: Recipe; imageUrl: string | undefined }> {
    return Array.from({ length: count }, (_, index) => ({
        recipe: createRecipe(`recipe-${index}`),
        imageUrl: undefined,
    }));
}

function createRecipe(id: string): Recipe {
    return {
        id: entityId<'recipe'>(id),
        name: 'Recipe',
        servings: 2,
        totalCalories: 600,
        visibility: RecipeVisibility.Private,
        usageCount: 0,
        createdAt: utcInstant('2026-01-01T00:00:00Z'),
        isOwnedByCurrentUser: true,
        isNutritionAutoCalculated: true,
        steps: [],
    };
}

describe('Library publication and manual nutrition', () => {
    it('keeps workflow status private to the owner and uses manual nutrition when available', () => {
        TestBed.configureTestingModule({ providers: [provideRouter([]), provideTranslateTesting()] });
        const fixture = TestBed.createComponent(RecipeLibraryCardComponent);
        const recipe = {
            ...createRecipe('own'),
            isNutritionAutoCalculated: false,
            manualCalories: 500,
            publicationStatus: 'Pending' as const,
        };
        fixture.componentRef.setInput('recipe', recipe);
        expect(fixture.componentInstance['status']()).toBe('RECIPE_PUBLICATION.Pending');
        const expectedPerServing = recipe.manualCalories / recipe.servings;
        expect(fixture.componentInstance['facts']().calories).toBe(expectedPerServing);
        fixture.componentRef.setInput('recipe', { ...recipe, isOwnedByCurrentUser: false });
        expect(fixture.componentInstance['status']()).toBeNull();
    });
    it('keeps recent recipe calories per serving with manual values and stored fallbacks', async () => {
        const { fixture } = setupComponent({ recentCount: 0, allCount: 0 });
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', { RECIPE_LIST: { RECENT_SERVING: '{{calories}} kcal' } }, true);
        await firstValueFrom(translate.use('en'));
        const recipe = { ...createRecipe('fallback'), isNutritionAutoCalculated: false };
        fixture.componentRef.setInput(
            'recentRecipeItems',
            [recipe, { ...recipe, id: 'manual', manualCalories: 440 }].map(item => ({ recipe: item, imageUrl: undefined })),
        );
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const labels = Array.from(host.querySelectorAll('.recent-recipes__copy .fd-ui-meta-text'), element => element.textContent);
        expect(labels).toEqual([expect.stringContaining('300'), expect.stringContaining('220')]);
    });
});
