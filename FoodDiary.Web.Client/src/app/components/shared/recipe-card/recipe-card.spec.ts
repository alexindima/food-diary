import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { type Observable, of, Subject } from 'rxjs';
import { describe, expect, it, type Mock, vi } from 'vitest';

import { waitForAsyncTasksAsync } from '../../../../testing/async-testing';
import { requiredItem } from '../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
// eslint-disable-next-line scope-imports/shared-ui -- shared card spec needs the concrete feature favorite service token
import { FavoriteRecipeService } from '../../../features/recipes/api/favorite-recipe.service';
import { AuthService } from '../../../services/auth.service';
import { ImageUploadFacade } from '../../../shared/lib/image-upload.facade';
import { RecipeVisibility } from '../../../shared/models/recipe.data';
import { RecipeCardComponent, type RecipeCardItem } from './recipe-card';

const TOTAL_TIME_MINUTES = 45;
const PREP_TIME_ONLY_MINUTES = 20;
const INGREDIENT_COUNT = 5;
const MOCK_RECIPE: RecipeCardItem = {
    id: 'recipe-1',
    name: 'Test Recipe',
    comment: 'Family weekend option',
    isOwnedByCurrentUser: true,
    prepTime: 15,
    cookTime: 30,
    servings: 1,
    totalProteins: 25,
    totalFats: 12,
    totalCarbs: 40,
    totalFiber: 6,
    totalAlcohol: 0,
    totalCalories: 368,
    qualityScore: 64,
    qualityGrade: 'yellow',
    steps: [{ ingredients: [{}, {}, {}] }, { ingredients: [{}, {}] }],
};

type RecipeCardTestContext = {
    component: RecipeCardComponent;
    el: HTMLElement;
    fixture: ComponentFixture<RecipeCardComponent>;
    ownerPreview: Mock<ImageUploadFacade['getOwnerPreview']>;
};

async function setupRecipeCardAsync(): Promise<RecipeCardTestContext> {
    const ownerPreview = vi.fn<ImageUploadFacade['getOwnerPreview']>();
    await TestBed.configureTestingModule({
        imports: [RecipeCardComponent],
        providers: [
            provideTranslateTesting(),
            { provide: ImageUploadFacade, useValue: { getOwnerPreview: ownerPreview } },
            {
                provide: FavoriteRecipeService,
                useValue: {
                    add: (): Observable<{ id: string }> => of({ id: 'favorite-recipe-1' }),
                    remove: (): Observable<void> => of(void 0),
                    getAll: (): Observable<[]> => of([]),
                },
            },
            {
                provide: AuthService,
                useValue: {
                    isAuthenticated: signal(true),
                },
            },
        ],
    }).compileComponents();

    const fixture = TestBed.createComponent(RecipeCardComponent);
    const component = fixture.componentInstance;
    fixture.componentRef.setInput('recipe', MOCK_RECIPE);
    fixture.componentRef.setInput('imageUrl', null);
    const el = fixture.nativeElement as HTMLElement;

    return { component, el, fixture, ownerPreview };
}

describe('RecipeCardComponent photo access', () => {
    it('keeps pending photos off the CDN and switches to it after publication', async () => {
        const { el, fixture, ownerPreview } = await setupRecipeCardAsync();
        const imageUrl = 'https://cdn.example.com/recipe-photo.webp';
        const photo = new Subject<string>();
        const recipe = { ...MOCK_RECIPE, imageUrl, imageAssetId: 'photo' };
        ownerPreview.mockReturnValue(photo.asObservable());

        fixture.componentRef.setInput('recipe', { ...recipe, visibility: RecipeVisibility.Private, publicationStatus: 'Pending' });
        fixture.detectChanges();
        TestBed.tick();
        expect(el.querySelector('.entity-card__thumb img')).toBeNull();
        expect(ownerPreview).toHaveBeenCalledExactlyOnceWith('photo');

        const dataUrl = 'data:image/webp;base64,UklGRg==';
        photo.next(dataUrl);
        await waitForAsyncTasksAsync();
        fixture.detectChanges();
        expect(el.querySelector('.entity-card__thumb img')?.getAttribute('src')).toBe(dataUrl);

        fixture.componentRef.setInput('recipe', { ...recipe, visibility: RecipeVisibility.Public, publicationStatus: null });
        fixture.detectChanges();
        await fixture.whenStable();
        expect(el.querySelector('.entity-card__thumb img')?.getAttribute('src')).toBe(imageUrl);
        expect(photo.observed).toBe(false);
        expect(ownerPreview).toHaveBeenCalledTimes(1);
    });
});

describe('RecipeCardComponent private gallery', () => {
    it('opens authorized cover and step photos only after the requested gallery settles', async () => {
        vi.stubGlobal(
            'matchMedia',
            vi.fn(() => ({ matches: false })),
        );
        try {
            const { component, fixture, el, ownerPreview } = await setupRecipeCardAsync();
            const coverUrl = 'data:image/webp;base64,UklGRg==';
            const stepUrl = 'data:image/webp;base64,UklGVw==';
            const unavailable = new Subject<string>();
            const step = new Subject<string>();
            const opened = vi.fn();
            component.open.subscribe(opened);
            ownerPreview
                .mockReturnValueOnce(of(coverUrl))
                .mockReturnValueOnce(unavailable.asObservable())
                .mockReturnValueOnce(step.asObservable());
            fixture.componentRef.setInput('recipe', {
                ...MOCK_RECIPE,
                visibility: RecipeVisibility.Private,
                imageUrl: '/cdn/private-cover.webp',
                imageAssetId: 'private-cover',
                images: [{ imageUrl: '/cdn/private-unavailable.webp', imageAssetId: 'private-unavailable' }],
                steps: [{ imageUrl: '/cdn/private-step.webp', imageAssetId: 'private-step' }],
            });
            await renderGalleryAsync(fixture);
            expect(ownerPreview).toHaveBeenCalledExactlyOnceWith('private-cover');
            const thumbnail = galleryControl(el, '.entity-card__thumb[role="button"]');
            expect(thumbnail.querySelector('img')?.getAttribute('src')).toBe(coverUrl);

            thumbnail.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
            await renderGalleryAsync(fixture);
            expect(ownerPreview.mock.calls).toEqual([['private-cover'], ['private-unavailable'], ['private-step']]);
            expect(document.querySelector('fd-ui-image-preview-dialog')).toBeNull();

            step.next(stepUrl);
            await renderGalleryAsync(fixture);
            expect(document.querySelector('fd-ui-image-preview-dialog')).toBeNull();
            unavailable.error(new Error('The protected photo is unavailable'));
            await renderGalleryAsync(fixture);

            const gallery = galleryControl(document, 'fd-ui-image-preview-dialog');
            const activeImage = galleryControl(gallery, '.fd-ui-image-preview-dialog__image');
            expect(activeImage.getAttribute('src')).toBe(coverUrl);
            expect(activeImage.getAttribute('alt')).toBe(MOCK_RECIPE.name);
            const buttons = gallery.querySelectorAll<HTMLButtonElement>('.fd-ui-image-preview-dialog__thumbnail');
            expect(Array.from(buttons, button => button.querySelector('img')?.getAttribute('src'))).toEqual([coverUrl, stepUrl]);
            galleryControl(gallery, '.fd-ui-image-preview-dialog__thumbnail:nth-child(2)').click();
            await renderGalleryAsync(fixture);
            expect(activeImage.getAttribute('src')).toBe(stepUrl);
            expect(opened).not.toHaveBeenCalled();
            expect(step.observed).toBe(false);

            galleryControl(gallery, '.fd-ui-dialog__close-button').click();
            await renderGalleryAsync(fixture);
            expect(document.querySelector('fd-ui-image-preview-dialog')).toBeNull();
        } finally {
            vi.unstubAllGlobals();
        }
    });
});

async function renderGalleryAsync(fixture: ComponentFixture<RecipeCardComponent>): Promise<void> {
    TestBed.tick();
    await waitForAsyncTasksAsync();
    fixture.detectChanges();
}

function galleryControl(root: ParentNode, selector: string): HTMLElement {
    const control = root.querySelector(selector);
    if (!(control instanceof HTMLElement)) {
        throw new Error(`Expected recipe gallery control ${selector}`);
    }
    return control;
}

describe('RecipeCardComponent content', () => {
    it('keeps catalog ingredient count and cooking time while moving long ingredient names and comments to details', async () => {
        const { component, el, fixture } = await setupRecipeCardAsync();
        fixture.componentRef.setInput('catalogLayout', true);
        fixture.componentRef.setInput('recipe', {
            ...MOCK_RECIPE,
            steps: [{ ingredients: [{ textName: 'olive oil' }, { productName: 'соль' }] }],
        });
        fixture.detectChanges();

        expect(component['ingredientCount']()).toBe(2);
        expect(el.querySelector('.entity-card__description')?.textContent).toContain(`${TOTAL_TIME_MINUTES} RECIPE_DETAIL.MIN`);
        expect(el.querySelector('.entity-card__description')?.textContent).not.toContain('Olive oil');
        expect(el.querySelector('.entity-card__comment')).toBeNull();
    });

    it('should display recipe name', async () => {
        const { el, fixture } = await setupRecipeCardAsync();
        fixture.detectChanges();

        const titleEl = el.querySelector('.entity-card__name');
        expect(titleEl?.textContent.trim()).toBe('Test Recipe');
    });

    it('should display calories', async () => {
        const { el, fixture } = await setupRecipeCardAsync();
        fixture.detectChanges();

        const caloriesEl = el.querySelector('.entity-card__calories-value');
        expect(caloriesEl?.textContent.trim()).toBe('368');
    });

    it('should display quality score progress', async () => {
        const { el, fixture } = await setupRecipeCardAsync();
        fixture.detectChanges();

        const labelEl = el.querySelector('.entity-card__quality-label');
        const valueEl = el.querySelector('.entity-card__quality-value');
        const fillEl = el.querySelector<HTMLElement>('.entity-card__quality-fill');

        expect(labelEl?.textContent.trim()).toBe('PRODUCT_CARD.QUALITY_SCORE');
        expect(valueEl?.textContent.trim()).toBe('64');
        expect(fillEl?.style.width).toBe('64%');
    });

    it('removes the previous quality score when a recipe has no rating', async () => {
        const { el, fixture } = await setupRecipeCardAsync();
        fixture.detectChanges();
        expect(el.querySelector('.entity-card__quality-value')?.textContent.trim()).toBe('64');
        fixture.componentRef.setInput('recipe', { ...MOCK_RECIPE, qualityScore: null });
        fixture.detectChanges();
        expect(el.querySelector('.entity-card__quality-value, .entity-card__quality-fill')).toBeNull();
    });

    it('should display recipe comment', async () => {
        const { el, fixture } = await setupRecipeCardAsync();
        fixture.detectChanges();

        const commentEl = el.querySelector('.entity-card__comment');
        expect(commentEl).not.toBeNull();
        expect(commentEl?.textContent.trim()).toBe('Family weekend option');
    });

    it('replaces the personal badge with the group badge for a shared recipe', async () => {
        const { el, fixture } = await setupRecipeCardAsync();
        const badge = (): string | undefined => el.querySelector('.entity-card__ownership-badge-icon')?.textContent.trim();
        fixture.detectChanges();
        expect(badge()).toBe('person');
        fixture.componentRef.setInput('recipe', { ...MOCK_RECIPE, isOwnedByCurrentUser: false });
        fixture.detectChanges();
        expect(badge()).toBe('groups');
    });

    it('should hide ownership badge when ownership display is disabled', async () => {
        const { component, el, fixture } = await setupRecipeCardAsync();
        fixture.componentRef.setInput('showOwnership', false);
        fixture.detectChanges();

        expect(component['ownershipIcon']()).toBeNull();
        expect(el.querySelector('.entity-card__ownership-badge')).toBeNull();
    });
});

describe('RecipeCardComponent events', () => {
    it('keeps catalog add and favorite actions separate from opening the recipe', async () => {
        const { component, el, fixture } = await setupRecipeCardAsync();
        fixture.componentRef.setInput('catalogLayout', true);
        fixture.detectChanges();
        const opened = vi.fn();
        const added = vi.fn();
        const favorited = vi.fn();
        component.open.subscribe(opened);
        component.addToMeal.subscribe(added);
        component.favoriteToggle.subscribe(favorited);

        el.querySelector<HTMLButtonElement>('.entity-card__compact-action')?.click();
        el.querySelector<HTMLButtonElement>('.entity-card__favorite-button')?.click();

        expect(added).toHaveBeenCalledOnce();
        expect(favorited).toHaveBeenCalledOnce();
        expect(opened).not.toHaveBeenCalled();
        expect(el.querySelector('.entity-card__compact-action')?.textContent).not.toContain('RECIPE_CARD.TO_DIARY');
    });

    it('uses a compact action without opening details and an icon for a missing photo', async () => {
        const { component, el, fixture } = await setupRecipeCardAsync();
        const add = vi.fn();
        const open = vi.fn();
        component.addToMeal.subscribe(add);
        component.open.subscribe(open);
        fixture.detectChanges();
        const button = el.querySelector<HTMLButtonElement>('.entity-card__compact-action');
        expect(button).not.toBeNull();
        button?.click();
        expect(add).toHaveBeenCalledOnce();
        expect(open).not.toHaveBeenCalled();
        expect(el.querySelector('fd-entity-card-actions')).toBeNull();
        expect(el.querySelector('.entity-card__thumb img')).toBeNull();
    });

    it('should emit open on card click', async () => {
        const { component, el, fixture } = await setupRecipeCardAsync();
        fixture.detectChanges();

        const openSpy = vi.fn();
        component['open'].subscribe(openSpy);

        const card = el.querySelector<HTMLElement>('.entity-card');
        card?.click();

        expect(openSpy).toHaveBeenCalledOnce();
    });

    it('should emit addToMeal on add button click', async () => {
        const { component, fixture } = await setupRecipeCardAsync();
        fixture.detectChanges();

        const addSpy = vi.fn();
        component['addToMeal'].subscribe(addSpy);

        component['addToMealFromCard']();

        expect(addSpy).toHaveBeenCalledOnce();
    });
});

describe('RecipeCardComponent interaction during updates', () => {
    it('ignores a mounted thumbnail after a refreshed recipe removes its photos', async () => {
        const { component, el, fixture } = await setupRecipeCardAsync();
        fixture.componentRef.setInput('recipe', { ...MOCK_RECIPE, imageUrl: '/recipe-cover.jpg' });
        const opened = vi.fn();
        component.open.subscribe(opened);
        fixture.detectChanges();
        const thumbnail = el.querySelector<HTMLElement>('.entity-card__thumb[role="button"]');
        if (thumbnail === null) {
            throw new Error('Expected the recipe thumbnail to be interactive');
        }

        fixture.componentRef.setInput('recipe', { ...MOCK_RECIPE, imageUrl: null });
        expect(thumbnail.isConnected).toBe(true);
        thumbnail.click();
        fixture.detectChanges();
        await fixture.whenStable();

        expect(document.querySelector('fd-ui-image-preview-dialog')).toBeNull();
        expect(opened).not.toHaveBeenCalled();
        expect(el.querySelector('.entity-card__thumb[role="button"]')).toBeNull();
        expect(el.querySelector('.entity-card__placeholder-icon')).not.toBeNull();
    });

    it('ignores a repeat favorite activation while pending and accepts it after settlement', async () => {
        const { component, el, fixture } = await setupRecipeCardAsync();
        const favorited = vi.fn();
        component.favoriteToggle.subscribe(favorited);
        fixture.detectChanges();
        const favorite = el.querySelector<HTMLButtonElement>('.entity-card__favorite-button');
        if (favorite === null) {
            throw new Error('Expected the recipe favorite button');
        }
        favorite.click();
        expect(favorited).toHaveBeenCalledOnce();

        fixture.componentRef.setInput('favoriteLoading', true);
        expect(favorite.isConnected).toBe(true);
        expect(favorite.disabled).toBe(false);
        favorite.click();
        expect(favorited).toHaveBeenCalledOnce();
        fixture.detectChanges();
        expect(favorite.disabled).toBe(true);

        fixture.componentRef.setInput('recipe', { ...MOCK_RECIPE, isFavorite: true });
        fixture.componentRef.setInput('favoriteLoading', false);
        fixture.detectChanges();
        expect(favorite.disabled).toBe(false);
        expect(favorite.getAttribute('aria-label')).toBe('RECIPE_DETAIL.REMOVE_FAVORITE');
        favorite.click();
        expect(favorited).toHaveBeenCalledTimes(2);
    });
});

describe('RecipeCardComponent total time', () => {
    it('should calculate total time as sum of prepTime and cookTime', async () => {
        const { component, fixture } = await setupRecipeCardAsync();
        fixture.detectChanges();
        expect(component['totalTime']()).toBe(TOTAL_TIME_MINUTES);
    });

    it('should return null for total time when both prepTime and cookTime are 0', async () => {
        const { component, fixture } = await setupRecipeCardAsync();
        fixture.componentRef.setInput('recipe', {
            ...MOCK_RECIPE,
            prepTime: 0,
            cookTime: 0,
        });
        fixture.detectChanges();
        expect(component['totalTime']()).toBeNull();
    });

    it('should return null for total time when prepTime and cookTime are null', async () => {
        const { component, fixture } = await setupRecipeCardAsync();
        fixture.componentRef.setInput('recipe', {
            ...MOCK_RECIPE,
            prepTime: null,
            cookTime: null,
        });
        fixture.detectChanges();
        expect(component['totalTime']()).toBeNull();
    });

    it('should handle only prepTime set', async () => {
        const { component, fixture } = await setupRecipeCardAsync();
        fixture.componentRef.setInput('recipe', {
            ...MOCK_RECIPE,
            prepTime: PREP_TIME_ONLY_MINUTES,
            cookTime: null,
        });
        fixture.detectChanges();
        expect(component['totalTime']()).toBe(PREP_TIME_ONLY_MINUTES);
    });
});

describe('RecipeCardComponent ingredients', () => {
    it('capitalizes ingredient summaries without changing the recipe used by actions', async () => {
        const { component, el, fixture } = await setupRecipeCardAsync();
        const recipe: RecipeCardItem = {
            ...MOCK_RECIPE,
            steps: [{ ingredients: [{ textName: 'olive oil' }, { productName: 'соль' }, { nestedRecipeName: 'sauce (GF)' }] }],
        };
        fixture.componentRef.setInput('recipe', recipe);
        fixture.detectChanges();

        expect(el.textContent).toContain('Olive oil, Соль, Sauce (GF)');
        expect(component.recipe()).toBe(recipe);
        expect(requiredItem(requiredItem(recipe.steps, 0).ingredients, 0).textName).toBe('olive oil');
    });

    it('should count ingredients across all steps', async () => {
        const { component, fixture } = await setupRecipeCardAsync();
        fixture.detectChanges();
        expect(component['ingredientCount']()).toBe(INGREDIENT_COUNT);
    });

    it('should return 0 ingredients when steps is null', async () => {
        const { component, fixture } = await setupRecipeCardAsync();
        fixture.componentRef.setInput('recipe', {
            ...MOCK_RECIPE,
            steps: null,
        });
        fixture.detectChanges();
        expect(component['ingredientCount']()).toBe(0);
    });

    it('should return 0 ingredients when steps is empty', async () => {
        const { component, fixture } = await setupRecipeCardAsync();
        fixture.componentRef.setInput('recipe', {
            ...MOCK_RECIPE,
            steps: [],
        });
        fixture.detectChanges();
        expect(component['ingredientCount']()).toBe(0);
    });

    it('should handle steps with null ingredients', async () => {
        const { component, fixture } = await setupRecipeCardAsync();
        fixture.componentRef.setInput('recipe', {
            ...MOCK_RECIPE,
            steps: [{ ingredients: null }, { ingredients: [{}, {}] }],
        });
        fixture.detectChanges();
        expect(component['ingredientCount']()).toBe(2);
    });
});

describe('RecipeCardComponent nutrition completeness', () => {
    it.each([false, true])('renders nutrition per serving without changing the source recipe, catalog layout: %s', async catalogLayout => {
        const { component, el, fixture } = await setupRecipeCardAsync();
        fixture.componentRef.setInput('catalogLayout', catalogLayout);
        const recipe = {
            ...MOCK_RECIPE,
            servings: 5,
            totalCalories: 2525,
            totalProteins: 180,
            totalFats: 235,
            totalCarbs: 25,
            totalFiber: 5,
        };
        fixture.componentRef.setInput('recipe', recipe);
        fixture.detectChanges();
        expect(el.querySelector('.entity-card__calories-value')?.textContent).toBe('505');
        expect(el.querySelector('.entity-card__calories-unit')?.textContent).toBe('GENERAL.UNITS.KCAL_PER_SERVING');
        expect(component['nutrition']()).toEqual({ proteins: 36, fats: 47, carbs: 5, fiber: 1, alcohol: 0 });
        expect(component.recipe()).toBe(recipe);
        expect(component.recipe().totalCalories).toBe(recipe.totalCalories);
    });

    it('keeps unavailable catalog nutrition distinct from zero and retains its incomplete-data warning', async () => {
        const { el, fixture } = await setupRecipeCardAsync();
        fixture.componentRef.setInput('catalogLayout', true);
        fixture.componentRef.setInput('recipe', { ...MOCK_RECIPE, totalCalories: null, missingIngredientCount: 2 });
        fixture.detectChanges();

        expect(el.querySelector('.entity-card__calories-value')?.textContent).toBe('—');
        expect(el.querySelector('fd-nutrient-badges')).toBeNull();
        expect(el.querySelector('.entity-card__nutrition-warning')).not.toBeNull();
        expect(el.querySelector('.entity-card__compact-action')).not.toBeNull();
    });

    it.each([null, 0, MOCK_RECIPE.totalCalories])(
        'keeps unknown and known calories distinct when nutrition is incomplete: %s',
        async calories => {
            const { el, fixture, component } = await setupRecipeCardAsync();
            fixture.componentRef.setInput('recipe', { ...MOCK_RECIPE, totalCalories: calories, missingIngredientCount: 2 });
            fixture.detectChanges();
            const warning = el.querySelector<HTMLButtonElement>('.entity-card__calories .entity-card__nutrition-warning');
            expect(warning).not.toBeNull();
            expect(el.querySelector('.entity-card__calories-value')?.textContent).toBe(calories === null ? '—' : String(calories));
            expect(el.querySelector('fd-nutrient-badges') !== null).toBe(calories !== null);
            const open = vi.spyOn(component.open, 'emit');
            warning?.click();
            expect(open).not.toHaveBeenCalled();
            fixture.componentRef.setInput('recipe', { ...MOCK_RECIPE, missingIngredientCount: 0 });
            fixture.detectChanges();
            expect(el.querySelector('.entity-card__nutrition-warning')).toBeNull();
        },
    );
});

describe('Recipe card nutrition fallback', () => {
    it('shows zero macros for an unavailable serving basis', async () => {
        const { fixture, component } = await setupRecipeCardAsync();
        fixture.componentRef.setInput('recipe', {
            ...MOCK_RECIPE,
            servings: 0,
            totalProteins: null,
            totalFats: null,
            totalCarbs: null,
            totalFiber: null,
            totalAlcohol: null,
        });
        fixture.detectChanges();
        expect(component['nutrition']()).toEqual({ proteins: 0, fats: 0, carbs: 0, fiber: 0, alcohol: 0 });
    });
});
