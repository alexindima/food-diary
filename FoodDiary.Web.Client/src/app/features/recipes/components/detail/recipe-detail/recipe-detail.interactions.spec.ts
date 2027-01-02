import { HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { firstValueFrom } from 'rxjs';
import { expect, it, type Mock, vi } from 'vitest';

import { environment } from '../../../../../../environments/environment';
import { waitForAsyncTasksAsync } from '../../../../../../testing/async-testing';
import { requiredItem } from '../../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import type { FavoriteRecipeHttpResponse } from '../../../../../shared/api/sdk/generated/model/favorite-recipe-http-response';
import type { OwnedImageContentHttpResponse } from '../../../../../shared/api/sdk/generated/model/owned-image-content-http-response';
import type { RecipeHttpResponse } from '../../../../../shared/api/sdk/generated/model/recipe-http-response';
import { DAILY_NUTRITION } from '../../../../../shared/lib/daily-nutrition';
import { type Recipe, RecipeVisibility } from '../../../../../shared/models/recipe.data';
import { recipeIngredientFromStored } from '../../../../../shared/models/recipe-ingredient';
import { utcInstant } from '../../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../../shared/models/semantics/entity-id';
import { ShoppingListAddFacade } from '../../../../shopping-lists/contracts/shopping-list-add';
import type { RecipeDetailActionResult } from '../recipe-detail-lib/recipe-detail.types';
import { RecipeDetailComponent } from './recipe-detail';

const FAVORITES_API = environment.apiUrls.favoriteRecipes;
const RECIPE_ID = entityId<'recipe'>('f3c53983-c66b-4667-908a-75611a213f42');
const FAVORITE_ID = 'fc6c9953-8b27-4d78-981c-b845baadfac6';
const SERVINGS = 2;

function recipe(overrides: Partial<Recipe> = {}): Recipe {
    return {
        id: RECIPE_ID,
        name: 'Stew with rice',
        servings: SERVINGS,
        createdAt: utcInstant('2026-05-01T12:00:00Z'),
        visibility: RecipeVisibility.Private,
        usageCount: 1,
        isOwnedByCurrentUser: true,
        isNutritionAutoCalculated: true,
        steps: [
            {
                id: 'first-step',
                stepNumber: 1,
                instruction: 'Serve the stew with cooked rice.',
                ingredients: [
                    recipeIngredientFromStored({
                        id: 'cooked-rice-ingredient',
                        nestedRecipeId: 'cooked-rice',
                        nestedRecipeName: 'Cooked rice',
                        amount: SERVINGS,
                    }),
                ],
            },
        ],
        ...overrides,
    };
}

async function renderDetailsAsync(
    data: Recipe,
    message = signal<string | null>(null),
): Promise<{
    fixture: ComponentFixture<RecipeDetailComponent>;
    host: HTMLElement;
    close: Mock<FdUiDialogRef<unknown, RecipeDetailActionResult>['close']>;
    addAll: Mock<ShoppingListAddFacade['addAllAsync']>;
    http: HttpTestingController;
}> {
    const close = vi.fn<FdUiDialogRef<unknown, RecipeDetailActionResult>['close']>();
    const addAll = vi.fn<ShoppingListAddFacade['addAllAsync']>().mockResolvedValue(undefined);
    TestBed.configureTestingModule({
        imports: [RecipeDetailComponent],
        providers: [
            provideTranslateTesting(),
            provideRouter([]),
            provideHttpClient(),
            provideHttpClientTesting(),
            { provide: DAILY_NUTRITION, useValue: vi.fn() },
            { provide: FD_UI_DIALOG_DATA, useValue: data },
            { provide: FdUiDialogRef, useValue: { close } },
        ],
    }).overrideComponent(RecipeDetailComponent, {
        add: {
            providers: [
                {
                    provide: ShoppingListAddFacade,
                    useValue: {
                        addAllAsync: addAll,
                        setScope: vi.fn(),
                        addedAmount: (): undefined => undefined,
                        target: signal(null),
                        busy: signal(false),
                        message,
                    },
                },
            ],
        },
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', { RECIPE_DETAIL: { SUMMARY: { SERVINGS_FEW: 'portions' } } });
    await firstValueFrom(translate.use('en'));
    const fixture = TestBed.createComponent(RecipeDetailComponent);
    fixture.detectChanges();
    return { fixture, host: fixture.nativeElement as HTMLElement, close, addAll, http: TestBed.inject(HttpTestingController) };
}

function button(host: HTMLElement, label: string): HTMLButtonElement {
    const control = [...host.querySelectorAll('button')].find(
        candidate => candidate.getAttribute('aria-label') === label || candidate.textContent.includes(label),
    );
    if (control === undefined) {
        throw new Error(`Expected recipe detail action ${label}`);
    }
    return control;
}

it('keeps ingredients and shopping available when a quick recipe opens directly in cooking mode', async () => {
    const quick = { ...recipe(), openCooking: true };
    requiredItem(quick.steps, 0).instruction = '';
    const { host, http, addAll } = await renderDetailsAsync(quick);
    http.expectOne({ method: 'GET', url: `${FAVORITES_API}/check/${RECIPE_ID}` }).flush(false);

    expect(host.querySelector('.recipe-detail > fd-ui-segmented-toggle')?.querySelectorAll('[role=radio]')).toHaveLength(2);
    expect(host.querySelector('fd-recipe-cooking-checklist')).toBeNull();
    expect(host.querySelector('section:not([hidden]) fd-recipe-detail-ingredient-preview')?.textContent).toContain('Cooked rice');
    button(host, 'RECIPE_DETAIL.ADD_TO_SHOPPING_LIST').click();
    expect(addAll).toHaveBeenCalledOnce();
    http.verify();
});

it('orders and renumbers cooking steps independently of the ingredient group', async () => {
    const stored = recipe();
    requiredItem(stored.steps, 0).instruction = '';
    stored.steps.push(
        { id: 'serve', stepNumber: 3, instruction: 'Serve', ingredients: [] },
        { id: 'mix', stepNumber: 2, instruction: 'Mix', ingredients: [] },
    );
    const { fixture, http } = await renderDetailsAsync(stored);
    http.expectOne({ method: 'GET', url: `${FAVORITES_API}/check/${RECIPE_ID}` }).flush(false);
    expect(fixture.componentInstance['cookingRecipe']()?.steps.map(step => [step.id, step.stepNumber])).toEqual([
        ['mix', 1],
        ['serve', 2],
    ]);
    expect(requiredItem(stored.steps, 1)).toMatchObject({ id: 'serve', stepNumber: 3 });
    http.verify();
});

it('skips a leading ingredient group when counting and displaying cooking steps', async () => {
    const stored = { ...recipe(), openCooking: true };
    requiredItem(stored.steps, 0).instruction = '';
    stored.steps.push({ id: 'serve', stepNumber: 2, instruction: 'Serve hot.', ingredients: [] });
    const { host, fixture, http } = await renderDetailsAsync(stored);
    http.expectOne({ method: 'GET', url: `${FAVORITES_API}/check/${RECIPE_ID}` }).flush(false);

    const checklist = host.querySelector('section:not([hidden]) fd-recipe-cooking-checklist');
    expect(checklist?.querySelectorAll('li')).toHaveLength(1);
    expect(checklist?.querySelector('li')?.textContent).toContain('Serve hot.');
    button(host, 'RECIPE_DETAIL.GUIDED').click();
    fixture.detectChanges();
    expect(host.querySelector('.recipe-cook-mode__instruction')?.textContent).toContain('Serve hot.');
    expect(host.querySelector('fd-recipe-detail-ingredient-preview')?.textContent).toContain('Cooked rice');
    expect(requiredItem(stored.steps, 1).stepNumber).toBe(2);
    http.verify();
});

it('preserves the exact eaten amount across unit switches and independent cooking adjustments', async () => {
    const { host, fixture, http } = await renderDetailsAsync(recipe({ cookedWeightGrams: 451 }));
    http.expectOne({ method: 'GET', url: `${FAVORITES_API}/check/${RECIPE_ID}` }).flush(false);
    const portion = fixture.componentInstance['portion'];
    const grams = 100;
    const gramsPerServing = 225.5;
    portion.switchUnit('grams');
    expect(portion.input()).toBe(gramsPerServing);
    portion.input.set(grams);
    portion.switchUnit('servings');
    button(host, 'PUBLIC_RECIPES.MORE').click();
    fixture.detectChanges();
    expect(portion.amount()).toBe(grams / gramsPerServing);
    expect(fixture.componentInstance['servings']()).toBe(SERVINGS + 1);
    portion.switchUnit('grams');
    expect(portion.input()).toBe(grams);
    http.verify();
});

it('opens with the saved portion independently of the cooking yield', async () => {
    const preferredServings = 0.75;
    const { fixture, http } = await renderDetailsAsync(recipe({ preferredServings }));
    http.expectOne({ method: 'GET', url: `${FAVORITES_API}/check/${RECIPE_ID}` }).flush(true);
    expect(fixture.componentInstance['portion'].input()).toBe(preferredServings);
    expect(fixture.componentInstance['servings']()).toBe(SERVINGS);
    http.verify();
});

it('keeps the catalog recommendation in servings when the cooked weight is unknown', async () => {
    const data = { ...recipe({ servingRevision: 'r1', preferredServings: 0.75 }), recommendedServings: 1.25, expectedRevision: 'r1' };
    const { fixture, http } = await renderDetailsAsync(data);
    http.expectOne({ method: 'GET', url: `${FAVORITES_API}/check/${RECIPE_ID}` }).flush(false);
    const portion = fixture.componentInstance['portion'];
    portion.switchUnit('grams');
    expect(portion.unit()).toBe('servings');
    expect(portion.input()).toBe(data.recommendedServings);
    http.verify();
});

it('shows localized cooked grams per original serving even without nutrition and when scaling ingredients', async () => {
    const { host, fixture, http } = await renderDetailsAsync(recipe({ cookedWeightGrams: 451 }));
    http.expectOne({ method: 'GET', url: `${FAVORITES_API}/check/${RECIPE_ID}` }).flush(false);
    const summary = host.querySelector('fd-recipe-detail-summary');
    expect(summary?.textContent).toContain('225.5 GENERAL.UNITS.G');
    button(host, 'PUBLIC_RECIPES.MORE').click();
    fixture.detectChanges();
    expect(host.querySelector('.portion-value')?.textContent).toBe(String(SERVINGS + 1));
    expect(summary?.textContent).toContain('225.5 GENERAL.UNITS.G');

    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('ru', { RECIPE_DETAIL: { SUMMARY: { SERVINGS_ONE: 'порция' } }, GENERAL: { UNITS: { G: 'г' } } });
    await firstValueFrom(translate.use('ru'));
    fixture.detectChanges();
    expect(summary?.textContent.replaceAll(/\s+/gu, ' ')).toContain('1 порция · 225,5 г');
    http.verify();
});

it('explains why shopping is disabled when all ingredients are at home and allows unchecking them', async () => {
    const { host, fixture, http, addAll } = await renderDetailsAsync(recipe());
    http.expectOne({ method: 'GET', url: `${FAVORITES_API}/check/${RECIPE_ID}` }).flush(false);
    const ingredient = host.querySelector('fd-recipe-detail-ingredient-preview input[type="checkbox"]');
    if (!(ingredient instanceof HTMLInputElement)) {
        throw new Error('Expected an ingredient checkbox.');
    }
    const add = button(host, 'RECIPE_DETAIL.ADD_TO_SHOPPING_LIST');
    ingredient.click();
    fixture.detectChanges();
    expect(add.disabled).toBe(true);
    expect(add.title).toBe('RECIPE_DETAIL.ALL_AT_HOME');
    add.click();
    expect(addAll).not.toHaveBeenCalled();

    ingredient.click();
    fixture.detectChanges();
    expect(add.disabled).toBe(false);
    expect(add.hasAttribute('title')).toBe(false);
    add.click();
    expect(addAll).toHaveBeenCalledOnce();
    http.verify();
});

it('reports a shopping failure once and keeps the recipe open for retry', async () => {
    const message = signal<string | null>(null);
    const { host, fixture, http, addAll, close } = await renderDetailsAsync(recipe(), message);
    http.expectOne({ method: 'GET', url: `${FAVORITES_API}/check/${RECIPE_ID}` }).flush(false);
    const error = vi.spyOn(TestBed.inject(FdUiToastService), 'error');
    const add = button(host, 'RECIPE_DETAIL.ADD_TO_SHOPPING_LIST');
    add.click();
    message.set('PUBLIC_RECIPES.SHOPPING_ERROR');
    fixture.detectChanges();
    expect(error).toHaveBeenCalledExactlyOnceWith('RECIPE_DETAIL.SHOPPING_LIST_ERROR');
    message.set(null);
    fixture.detectChanges();
    add.click();
    expect(addAll).toHaveBeenCalledTimes(2);
    expect(close).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledOnce();
    http.verify();
});

it('allows a used recipe to pass its localized nested servings to the shopping list while editing stays unavailable', async () => {
    const { host, close, addAll, http } = await renderDetailsAsync(recipe());
    http.expectOne({ method: 'GET', url: `${FAVORITES_API}/check/${RECIPE_ID}` }).flush(false);

    expect(host.textContent).toContain('RECIPE_DETAIL.WARNING_IN_USE');
    expect(button(host, 'RECIPE_DETAIL.ACTIONS')).toBeInstanceOf(HTMLButtonElement);
    expect(host.textContent).not.toContain('RECIPE_DETAIL.EDIT_BUTTON');
    expect(host.textContent).not.toContain('RECIPE_DETAIL.DELETE_BUTTON');
    button(host, 'RECIPE_DETAIL.ADD_TO_SHOPPING_LIST').click();
    expect(addAll).toHaveBeenCalledExactlyOnceWith([
        {
            index: 0,
            requiredAmount: SERVINGS,
            portionNote: expect.any(Function) as unknown,
            item: { name: 'Cooked rice', note: '2 portions', isChecked: false },
        },
    ]);
    expect(close).not.toHaveBeenCalled();

    button(host, 'COMMON.CLOSE').click();
    expect(close).toHaveBeenCalledExactlyOnceWith();
    http.verify();
});

it('updates unknown ingredient labels in an open recipe', async () => {
    const stored = recipe();
    requiredItem(stored.steps, 0).ingredients.push(recipeIngredientFromStored({ id: 'missing', productId: 'missing-product', amount: 1 }));
    const { fixture, host, http } = await renderDetailsAsync(stored);
    http.expectOne({ method: 'GET', url: `${FAVORITES_API}/check/${RECIPE_ID}` }).flush(false);
    const preview = host.querySelector('fd-recipe-detail-ingredient-preview');
    expect(preview?.textContent).toContain('RECIPE_DETAIL.UNKNOWN_INGREDIENT');
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('ru', { RECIPE_DETAIL: { UNKNOWN_INGREDIENT: 'Неизвестный ингредиент' } });
    await firstValueFrom(translate.use('ru'));
    fixture.detectChanges();
    expect(preview?.textContent).toContain('Неизвестный ингредиент');
    http.verify();
});

it('localizes the summary quantity of a nested recipe and keeps the authored amount text', async () => {
    const stored = recipe();
    const halfServing = 0.5;
    const authoredAmount = '1/2 ч. л.';
    requiredItem(stored.steps, 0).ingredients = [
        recipeIngredientFromStored({
            id: 'cooked-rice-ingredient',
            nestedRecipeId: 'cooked-rice',
            nestedRecipeName: 'Cooked rice',
            amount: halfServing,
        }),
        recipeIngredientFromStored({ id: 'salt-ingredient', textName: 'Salt', amountText: authoredAmount, amount: 0 }),
    ];
    const { fixture, host, http, addAll } = await renderDetailsAsync(stored);
    http.expectOne({ method: 'GET', url: `${FAVORITES_API}/check/${RECIPE_ID}` }).flush(false);
    const amounts = (): string[] =>
        Array.from(
            host.querySelectorAll('section:not([hidden]) fd-recipe-detail-ingredient-preview .recipe-detail__list-row strong'),
            amount => amount.textContent.replaceAll(/\s+/gu, ' ').trim(),
        );

    expect(amounts()).toEqual(['0.5 portions', authoredAmount]);
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('ru', { RECIPE_DETAIL: { SUMMARY: { SERVINGS_FEW: 'порции' } } });
    await firstValueFrom(translate.use('ru'));
    fixture.detectChanges();

    expect(amounts()).toEqual(['0,5 порции', authoredAmount]);
    button(host, 'RECIPE_DETAIL.ADD_TO_SHOPPING_LIST').click();
    expect(addAll).toHaveBeenCalledExactlyOnceWith([
        {
            index: 0,
            requiredAmount: halfServing,
            portionNote: expect.any(Function) as unknown,
            item: { name: 'Cooked rice', note: '0.5 порции', isChecked: false },
        },
        { index: 1, item: { name: 'Salt', note: authoredAmount, isChecked: false } },
    ]);
    http.verify();
});

it('favorites a public recipe once before repaint and cancels the obsolete status check', async () => {
    const shared = recipe({ isOwnedByCurrentUser: false, visibility: RecipeVisibility.Public });
    const { fixture, host, close, http } = await renderDetailsAsync(shared);
    const status = http.expectOne({ method: 'GET', url: `${FAVORITES_API}/check/${RECIPE_ID}` });
    expect(host.textContent).toContain('RECIPE_DETAIL.WARNING_NOT_OWNER');
    const favorite = button(host, 'RECIPE_DETAIL.ADD_FAVORITE');
    favorite.click();
    favorite.click();
    const add = http.expectOne({ method: 'POST', url: FAVORITES_API });
    expect(add.request.body).toMatchObject({ recipeId: RECIPE_ID });
    expect(status.cancelled).toBe(true);
    fixture.detectChanges();
    expect(favorite.disabled).toBe(true);

    add.flush({
        id: FAVORITE_ID,
        recipeId: RECIPE_ID,
        recipeName: shared.name,
        createdAtUtc: '2026-05-02T12:00:00Z',
        servings: SERVINGS,
        ingredientCount: 1,
    } satisfies FavoriteRecipeHttpResponse);
    fixture.detectChanges();
    expect(button(host, 'RECIPE_DETAIL.REMOVE_FAVORITE').disabled).toBe(false);
    expect(close).not.toHaveBeenCalled();

    button(host, 'COMMON.CLOSE').click();
    expect(close).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ id: RECIPE_ID, action: 'FavoriteChanged', favoriteChanged: true }),
    );
    http.verify();
});

it('retries a publication refresh without replacing the open recipe snapshot after a concurrent edit', async () => {
    const oldAsset = entityId<'image-asset'>('bdcd39fc-f901-4b09-864f-3f70e581ace9');
    const newAsset = entityId<'image-asset'>('22404104-99f8-4ca4-8da6-674c00ea4053');
    const oldPreview = 'data:image/webp;base64,UklGRg==';
    const note = 'Please use a photo of the finished dish.';
    const submitted = recipe({ imageAssetId: oldAsset, publicationStatus: 'ChangesRequested', publicationReason: note });
    const { fixture, host, http, addAll, close } = await renderDetailsAsync(submitted);
    const status = (): string | undefined => host.querySelector('fd-recipe-publication-notice [role="status"]')?.textContent;
    const cover = (): string | null | undefined => host.querySelector('fd-public-recipe-gallery .gallery-cover img')?.getAttribute('src');
    const recipeUrl = `${environment.apiUrls.recipes}/${RECIPE_ID}?includePublic=false&includeDraft=false`;
    const failedMessage = 'RECIPE_PUBLICATION.REFRESH_FAILED';

    http.expectOne({ method: 'GET', url: `${FAVORITES_API}/check/${RECIPE_ID}` }).flush(false);
    expect(cover()).toBeUndefined();
    http.expectOne({ method: 'GET', url: `${environment.apiUrls.images}/${oldAsset}/content` }).flush({
        dataUrl: oldPreview,
    } satisfies OwnedImageContentHttpResponse);
    await waitForAsyncTasksAsync();
    fixture.detectChanges();
    expect(status()).toContain('RECIPE_PUBLICATION.ChangesRequested');
    expect(status()).toContain('RECIPE_PUBLICATION.ACTIVE_VERSION');
    expect(status()).toContain(note);
    expect(cover()).toBe(oldPreview);

    const refresh = button(host, 'RECIPE_PUBLICATION.REFRESH');
    refresh.click();
    refresh.click();
    TestBed.tick();
    const failedRead = http.expectOne({ method: 'GET', url: recipeUrl });
    fixture.detectChanges();
    expect(refresh.disabled).toBe(true);
    failedRead.flush({}, { status: HttpStatusCode.ServiceUnavailable, statusText: 'Unavailable' });
    await waitForAsyncTasksAsync();
    fixture.detectChanges();
    expect(status()).toContain(failedMessage);
    expect(status()).toContain(note);
    expect(cover()).toBe(oldPreview);

    expect(refresh.disabled).toBe(false);
    refresh.click();
    TestBed.tick();
    const retry = http.expectOne({ method: 'GET', url: recipeUrl });
    fixture.detectChanges();
    expect(status()).not.toContain(failedMessage);
    retry.flush({
        id: submitted.id,
        name: 'New recipe title',
        createdAt: submitted.createdAt,
        servings: submitted.servings + 1,
        usageCount: submitted.usageCount,
        isOwnedByCurrentUser: true,
        isNutritionAutoCalculated: true,
        visibility: RecipeVisibility.Private,
        publicationStatus: null,
        imageAssetId: newAsset,
        steps: [],
    } satisfies RecipeHttpResponse);
    fixture.detectChanges();
    expect(status()).toBeUndefined();
    expect(refresh.isConnected).toBe(false);
    expect(host.querySelector('.recipe-detail > [aria-live="polite"]:not([hidden])')?.textContent).toContain(
        'RECIPE_DETAIL.VERSION_CHANGED',
    );
    expect(cover()).toBe(oldPreview);
    expect(host.querySelector('h2')?.textContent).toContain(submitted.name);
    expect(host.querySelector('fd-recipe-cooking-checklist')?.textContent).toContain('Serve the stew with cooked rice.');
    expect(host.querySelector('fd-recipe-detail-ingredient-preview')?.textContent).toContain('Cooked rice');
    button(host, 'RECIPE_DETAIL.ADD_TO_SHOPPING_LIST').click();
    expect(addAll.mock.calls[0]?.[0][0]?.item.note).toBe('2 portions');
    const confirm = fixture.componentInstance['onAddToMealAsync']();
    http.expectOne({ method: 'GET', url: recipeUrl.replace('includePublic=false', 'includePublic=true') }).flush({
        ...submitted,
        servingRevision: 'updated',
        servings: SERVINGS + 1,
    });
    await confirm;
    TestBed.tick();
    http.expectOne({ method: 'GET', url: `${FAVORITES_API}/check/${RECIPE_ID}` }).flush(false);
    fixture.detectChanges();
    expect(host.textContent).toContain('RECIPE_PORTION.CHANGED');
    expect(close).not.toHaveBeenCalled();
    http.verify();
});
