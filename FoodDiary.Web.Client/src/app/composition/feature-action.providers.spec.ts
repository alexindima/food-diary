import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PREMIUM_TRIAL_ACTIONS } from '../components/shared/premium-required-dialog/premium-trial-actions';
import { DietologistService } from '../features/dietologist/api/dietologist.service';
import { DIETOLOGIST_RELATIONSHIP_ACTIONS } from '../features/dietologist/contracts/relationship-actions';
import { GoalsService } from '../features/goals/api/goals.service';
import { CALORIE_GOAL_ACTIONS } from '../features/goals/contracts/calorie-goal-actions';
import { NUTRITION_GOAL_LOOKUP } from '../features/goals/contracts/nutrition-goal-lookup';
import { HydrationService } from '../features/hydration/api/hydration.service';
import { HYDRATION_ACTIONS } from '../features/hydration/contracts/hydration-actions';
import { FavoriteMealService } from '../features/meals/api/favorite-meal.service';
import { MealService } from '../features/meals/api/meal.service';
import { FAVORITE_PRODUCTS, FAVORITE_RECIPES } from '../features/meals/contracts/favorite-foods';
import { FAVORITE_MEAL_ACTIONS, MEAL_ACTIONS } from '../features/meals/contracts/meal-actions';
import { NutritionAssistantService } from '../features/nutrition-assistant/api/nutrition-assistant.service';
import {
    ASSISTANT_AVAILABLE,
    ASSISTANT_FEATURE,
    READ_ASSISTANT_CONSENT,
} from '../features/nutrition-assistant/contracts/assistant-availability';
import { PremiumBillingService } from '../features/premium/api/premium-billing.service';
import { FavoriteProductService } from '../features/products/api/favorite-product.service';
import { OpenFoodFactsService } from '../features/products/api/open-food-facts.service';
import { ProductService } from '../features/products/api/product.service';
import {
    EXTERNAL_BARCODE_LOOKUP,
    INGREDIENT_PRODUCTS,
    PRODUCT_LOOKUP,
    PRODUCT_PICKER,
    RECENT_PRODUCTS,
} from '../features/products/contracts/product-lookup';
import { FavoriteRecipeService } from '../features/recipes/api/favorite-recipe.service';
import { RecipeService } from '../features/recipes/api/recipe.service';
import { INGREDIENT_RECIPES, RECIPE_LOOKUP, RECIPE_PICKER } from '../features/recipes/contracts/recipe-lookup';
import { ClientTasksService } from '../features/recommendations/api/client-tasks.service';
import { DIARY_TASKS } from '../features/recommendations/contracts/diary-tasks';
import { DAILY_NUTRITION } from '../features/statistics/contracts/daily-nutrition';
import { DailyNutritionService } from '../features/statistics/lib/daily-nutrition.service';
import { UsdaService } from '../features/usda/api/usda.service';
import { USDA_PRODUCT_LINK } from '../features/usda/contracts/usda-product-link';
import { FeatureAccessService } from '../shared/api/feature-access.service';
import { READ_SUBSCRIPTION_PLAN } from '../shared/auth/subscription-plan.service';
import { calendarDate, utcInstant } from '../shared/models/semantics/date-value';
import { entityId } from '../shared/models/semantics/entity-id';
import { usdaFoodId } from '../shared/models/semantics/usda-food-id';
import { NEXT_NOTIFICATION_TASK } from '../shared/notifications/notification-task';
import { FEATURE_ACTION_PROVIDERS } from './feature-action.providers';

const HYDRATION_AMOUNT = 250;
const FAVORITES_PAGE_SIZE = 10;
const hydrationOwner = {
    getEntriesUtc: vi.fn(() => of([])),
    addEntry: vi.fn(() => of({ id: 'entry', timestampUtc: '2026-10-07T00:00:00Z', amountMl: HYDRATION_AMOUNT })),
    deleteEntry: vi.fn(() => of(undefined)),
};
const relationshipOwner = {
    getRelationship: vi.fn(() => of(null)),
    invite: vi.fn(() => of(undefined)),
    updatePermissions: vi.fn(() => of(undefined)),
    revokeRelationship: vi.fn(() => of(undefined)),
};

describe('Saved portions composition', () => {
    const standardAmount = 100;
    const personalAmount = 125;
    it.each([true, false])('restores a product with a personal portion only when explicitly saved (%s)', async hasPreferredPortion => {
        const product = {
            id: entityId<'favorite-product'>('saved'),
            productId: entityId<'product'>('milk'),
            createdAtUtc: utcInstant('2026-06-01T08:00:00Z'),
            productName: 'Milk',
            caloriesPerBase: 60,
            proteinsPerBase: 4,
            fatsPerBase: 3,
            carbsPerBase: 5,
            fiberPerBase: 0,
            alcoholPerBase: 0,
            qualityScore: 80,
            qualityGrade: 'green' as const,
            baseUnit: 'ML',
            defaultPortionAmount: standardAmount,
            isOwnedByCurrentUser: false,
            preferredPortionAmount: hasPreferredPortion ? personalAmount : standardAmount,
            hasPreferredPortion,
            measurementRevision: 3,
        };
        const result = { ...product, id: entityId<'favorite-product'>('new-id') };
        const owner = {
            getPage: vi.fn(() => of({ data: [product] })),
            add: vi.fn(() => of(result)),
            remove: vi.fn(() => of(undefined)),
            update: vi.fn(() => of(product)),
        };
        TestBed.configureTestingModule({ providers: [...FEATURE_ACTION_PROVIDERS, { provide: FavoriteProductService, useValue: owner }] });
        const actions = TestBed.inject(FAVORITE_PRODUCTS);
        await firstValueFrom(actions.page(2, FAVORITES_PAGE_SIZE, 'milk'));
        expect(owner.getPage).toHaveBeenCalledExactlyOnceWith(2, FAVORITES_PAGE_SIZE, 'milk');
        await firstValueFrom(actions.save(product, null));
        expect(owner.update).toHaveBeenCalledExactlyOnceWith(product.id, null, null, {
            expectedMeasurementRevision: 3,
            preserveName: true,
        });
        const restored = await firstValueFrom(actions.restore(product));
        expect(owner.add).toHaveBeenCalledExactlyOnceWith(
            product.productId,
            undefined,
            hasPreferredPortion ? product.preferredPortionAmount : undefined,
            product.measurementRevision,
        );
        await firstValueFrom(actions.remove(restored));
        expect(owner.remove).toHaveBeenCalledExactlyOnceWith(result.id);
        const legacy = { ...product, measurementRevision: undefined };
        await firstValueFrom(actions.save(legacy, null));
        await firstValueFrom(actions.restore(legacy));
        expect(owner.update).toHaveBeenLastCalledWith(product.id, null, null, { expectedMeasurementRevision: 0, preserveName: true });
        expect(owner.add).toHaveBeenLastCalledWith(product.productId, undefined, hasPreferredPortion ? personalAmount : undefined, 0);
    });
});
describe('Saved recipe portions composition', () => {
    it('preserves the reviewed serving revision and personal title on recipe undo', async () => {
        const recipe = {
            id: entityId<'favorite-recipe'>('saved'),
            recipeId: entityId<'recipe'>('source'),
            createdAtUtc: utcInstant('2026-06-01T08:00:00Z'),
            name: 'Lunch',
            recipeName: 'Soup',
            servings: 2,
            ingredientCount: 3,
            preferredServings: 0.75,
            servingRevision: 'r2',
        };
        const owner = {
            getPage: vi.fn(() => of({ data: [recipe] })),
            add: vi.fn(() => of(recipe)),
            remove: vi.fn(() => of(undefined)),
            update: vi.fn(() => of(recipe)),
        };
        TestBed.configureTestingModule({ providers: [...FEATURE_ACTION_PROVIDERS, { provide: FavoriteRecipeService, useValue: owner }] });
        const actions = TestBed.inject(FAVORITE_RECIPES);
        await firstValueFrom(actions.page(1, FAVORITES_PAGE_SIZE, 'soup'));
        expect(owner.getPage).toHaveBeenCalledExactlyOnceWith(1, FAVORITES_PAGE_SIZE, 'soup');
        await firstValueFrom(actions.save(recipe, null));
        expect(owner.update).toHaveBeenCalledExactlyOnceWith(recipe.id, null, recipe.servingRevision);
        await firstValueFrom(actions.remove(recipe));
        expect(owner.remove).toHaveBeenCalledExactlyOnceWith(recipe.id);
        await firstValueFrom(actions.restore(recipe));
        expect(owner.add).toHaveBeenCalledExactlyOnceWith(recipe.recipeId, recipe.name, recipe.preferredServings, recipe.servingRevision);
        const legacy = { ...recipe, name: null, preferredServings: null, servingRevision: undefined };
        await firstValueFrom(actions.save(legacy, null));
        await firstValueFrom(actions.restore(legacy));
        expect(owner.update).toHaveBeenLastCalledWith(recipe.id, null, '');
        expect(owner.add).toHaveBeenLastCalledWith(recipe.recipeId, undefined, undefined, undefined);
    });
});

describe('Diary task composition', () => {
    it('looks up only the next open task in the notification window and clears it when the list becomes empty', async () => {
        const fromUtc = utcInstant('2026-10-07T00:00:00Z');
        const toUtc = utcInstant('2026-10-08T00:00:00Z');
        const task = { id: entityId<'client-task'>('active') };
        const owner = {
            getPage: vi
                .fn()
                .mockReturnValueOnce(of([task]))
                .mockReturnValueOnce(of([])),
        };
        TestBed.configureTestingModule({ providers: [...FEATURE_ACTION_PROVIDERS, { provide: ClientTasksService, useValue: owner }] });
        const nextTask = TestBed.inject(NEXT_NOTIFICATION_TASK);
        await expect(firstValueFrom(nextTask(fromUtc, toUtc))).resolves.toEqual(task);
        expect(owner.getPage).toHaveBeenCalledExactlyOnceWith(1, { archived: false, openOnly: true, fromUtc, toUtc }, 1, { silent: true });
        await expect(firstValueFrom(nextTask(fromUtc, toUtc))).resolves.toBeNull();
    });

    it('reports a missing task as null when the assigned task is no longer active', async () => {
        const owner = { getPage: vi.fn(() => of([])) };
        TestBed.configureTestingModule({ providers: [...FEATURE_ACTION_PROVIDERS, { provide: ClientTasksService, useValue: owner }] });
        const id = entityId<'client-task'>('archived');
        await expect(firstValueFrom(TestBed.inject(DIARY_TASKS).getTask(id))).resolves.toBeNull();
        expect(owner.getPage).toHaveBeenCalledExactlyOnceWith(1, { taskId: id, archived: false }, 1);
    });

    it('keeps diary reads scoped and passes the exact completion revision back on undo', async () => {
        const id = entityId<'client-task'>('task');
        const mealId = entityId<'meal'>('meal');
        const revision = utcInstant('2026-12-30T11:23:04.123456Z');
        const owner = {
            getMyTasks: vi.fn(() => of([])),
            getPage: vi.fn(() => of([{ id }])),
            changeStatus: vi.fn(() => of({ id, statusChangedAtUtc: revision })),
        };
        TestBed.configureTestingModule({ providers: [...FEATURE_ACTION_PROVIDERS, { provide: ClientTasksService, useValue: owner }] });
        const tasks = TestBed.inject(DIARY_TASKS);
        const change = vi.fn();
        const subscription = tasks.changed$.subscribe(change);
        await firstValueFrom(tasks.getDay('2026-12-30'));
        expect(owner.getMyTasks).toHaveBeenCalledExactlyOnceWith({ diaryDate: '2026-12-30', archived: false });
        await expect(firstValueFrom(tasks.getTask(id))).resolves.toEqual({ id });
        expect(owner.getPage).toHaveBeenCalledExactlyOnceWith(1, { taskId: id, archived: false }, 1);
        expect(change).not.toHaveBeenCalled();
        const completed = await firstValueFrom(tasks.complete(id, mealId, null));
        const reopened = await firstValueFrom(tasks.reopen(id, completed.statusChangedAtUtc));
        expect(change.mock.calls).toEqual([[completed], [reopened]]);
        subscription.unsubscribe();
        expect(owner.changeStatus.mock.calls).toEqual([
            [id, 'Completed', { mealId, expectedStatusChangedAtUtc: null }],
            [id, 'Open', { expectedStatusChangedAtUtc: revision }],
        ]);
    });
});

describe('Lazy capability composition', () => {
    beforeEach(() => {
        hydrationOwner.addEntry.mockClear();
        hydrationOwner.getEntriesUtc.mockClear();
        for (const method of Object.values(relationshipOwner)) {
            method.mockClear();
        }
        TestBed.configureTestingModule({
            providers: [
                ...FEATURE_ACTION_PROVIDERS,
                {
                    provide: HydrationService,
                    useValue: hydrationOwner,
                },
                {
                    provide: DietologistService,
                    useValue: relationshipOwner,
                },
            ],
        });
    });

    it('forwards the UTC history date to the lazy hydration owner', async () => {
        const day = calendarDate('2026-10-06');
        const request = TestBed.inject(HYDRATION_ACTIONS).getEntriesUtc(day);
        expect(hydrationOwner.getEntriesUtc).not.toHaveBeenCalled();
        await expect(firstValueFrom(request)).resolves.toEqual([]);
        expect(hydrationOwner.getEntriesUtc).toHaveBeenCalledExactlyOnceWith(day);
    });

    it('resolves an overridden owner and keeps the selected hydration instant', async () => {
        const timestamp = new Date('2026-10-07T00:15:00+05:45');
        const request = TestBed.inject(HYDRATION_ACTIONS).addEntry(HYDRATION_AMOUNT, timestamp);
        expect(hydrationOwner.addEntry).not.toHaveBeenCalled();
        await firstValueFrom(request);
        expect(hydrationOwner.addEntry).toHaveBeenCalledExactlyOnceWith(HYDRATION_AMOUNT, timestamp);
    });

    it('reads and revokes the relationship through the lazy feature', async () => {
        const actions = TestBed.inject(DIETOLOGIST_RELATIONSHIP_ACTIONS);
        const relationship = actions.getRelationship();
        expect(relationshipOwner.getRelationship).not.toHaveBeenCalled();
        expect(await firstValueFrom(relationship)).toBeNull();
        const id = entityId<'dietologist-invitation'>('invite-a');
        await firstValueFrom(actions.revokeRelationship(id));
        expect(relationshipOwner.getRelationship).toHaveBeenCalledOnce();
        expect(relationshipOwner.revokeRelationship).toHaveBeenCalledExactlyOnceWith(id);
    });

    it('sends the chosen sharing permissions after invitation and can later restrict them', async () => {
        const actions = TestBed.inject(DIETOLOGIST_RELATIONSHIP_ACTIONS);
        const permissions = {
            shareProfile: true,
            shareMeals: true,
            shareStatistics: false,
            shareWeight: false,
            shareWaist: false,
            shareGoals: false,
            shareHydration: false,
            shareFasting: false,
        };
        const invitation = { dietologistEmail: 'dietologist@example.test', permissions };
        const restricted = { ...permissions, shareMeals: false };

        await firstValueFrom(actions.invite(invitation));
        const id = entityId<'dietologist-invitation'>('invite-b');
        await firstValueFrom(actions.updatePermissions(id, permissions, restricted));

        expect(relationshipOwner.invite).toHaveBeenCalledExactlyOnceWith(invitation);
        expect(relationshipOwner.updatePermissions).toHaveBeenCalledExactlyOnceWith(id, permissions, restricted);
    });

    it('deletes the exact hydration entry selected for undo', async () => {
        const entryId = entityId<'hydration-entry'>('hydration-to-undo');
        await firstValueFrom(TestBed.inject(HYDRATION_ACTIONS).deleteEntry(entryId));
        expect(hydrationOwner.deleteEntry).toHaveBeenCalledExactlyOnceWith(entryId);
    });
});

describe('Assistant availability and nutrition goals', () => {
    beforeEach(() => {
        TestBed.configureTestingModule({ providers: [...FEATURE_ACTION_PROVIDERS] });
    });

    it('tracks assistant availability as feature access changes', () => {
        const access = signal(false);
        const enabled = vi.fn(() => access);
        TestBed.overrideProvider(FeatureAccessService, { useValue: { enabled } });
        const available = TestBed.inject(ASSISTANT_AVAILABLE);
        expect(enabled).toHaveBeenCalledExactlyOnceWith(ASSISTANT_FEATURE);
        expect(available()).toBe(false);
        access.set(true);
        expect(available()).toBe(true);
    });

    it('loads goals and assistant consent independently only when subscribed', async () => {
        const goals = { dailyCalorieTarget: 2100 };
        const consent = { accepted: false, revision: 3 };
        const getGoals = vi.fn(() => of(goals));
        const readConsent = vi.fn(() => of(consent));
        TestBed.overrideProvider(GoalsService, { useValue: { getGoals } });
        TestBed.overrideProvider(NutritionAssistantService, { useValue: { readConsent } });

        const target = TestBed.inject(NUTRITION_GOAL_LOOKUP)();
        const permission = TestBed.inject(READ_ASSISTANT_CONSENT)();
        expect(getGoals).not.toHaveBeenCalled();
        expect(await firstValueFrom(target)).toEqual(goals);
        expect(readConsent).not.toHaveBeenCalled();
        expect(await firstValueFrom(permission)).toEqual(consent);
        expect(getGoals).toHaveBeenCalledOnce();
        expect(readConsent).toHaveBeenCalledOnce();
    });
});

describe('Lazy meal and recipe actions', () => {
    it('lazily loads the selected meal, then deletes only the displayed revision', async () => {
        const created = { id: entityId<'meal'>('meal-source') };
        const owner = { getById: vi.fn(() => of(created)), deleteById: vi.fn(() => of(undefined)) };
        TestBed.configureTestingModule({ providers: [...FEATURE_ACTION_PROVIDERS, { provide: MealService, useValue: owner }] });
        const actions = TestBed.inject(MEAL_ACTIONS);
        const selected = actions.getById(created.id);
        expect(owner.getById).not.toHaveBeenCalled();

        expect(await firstValueFrom(selected)).toBe(created);
        expect(owner.getById).toHaveBeenCalledExactlyOnceWith(created.id);
        await firstValueFrom(actions.deleteById(created.id, 'seen'));

        expect(owner.deleteById).toHaveBeenCalledExactlyOnceWith(created.id, 'seen');
    });

    it('uses separate favorite-record and meal identifiers across lookup, add and remove', async () => {
        const source = entityId<'meal'>('saved-meal');
        const favorite = { id: entityId<'favorite-meal'>('favorite-record'), mealId: source };
        const owner = {
            getLookupPage: vi.fn(() => of([favorite])),
            add: vi.fn(() => of(favorite)),
            remove: vi.fn(() => of(undefined)),
        };
        TestBed.configureTestingModule({ providers: [...FEATURE_ACTION_PROVIDERS, { provide: FavoriteMealService, useValue: owner }] });
        const actions = TestBed.inject(FAVORITE_MEAL_ACTIONS);

        expect(await firstValueFrom(actions.getLookupPage([source]))).toEqual([favorite]);
        expect(await firstValueFrom(actions.add(source))).toBe(favorite);
        await firstValueFrom(actions.remove(favorite.id));

        expect(owner.getLookupPage).toHaveBeenCalledExactlyOnceWith([source]);
        expect(owner.add).toHaveBeenCalledExactlyOnceWith(source);
        expect(owner.remove).toHaveBeenCalledExactlyOnceWith(favorite.id);
    });

    it('passes legacy recipe identifiers unchanged and retains the missing-ingredient result', async () => {
        const owner = { getById: vi.fn(() => of(null)) };
        TestBed.configureTestingModule({ providers: [...FEATURE_ACTION_PROVIDERS, { provide: RecipeService, useValue: owner }] });
        const recipeId = 'old-cookbook/summer lunch';
        const result = await firstValueFrom(TestBed.inject(RECIPE_LOOKUP).getById(recipeId));

        expect(result).toBeNull();
        expect(owner.getById).toHaveBeenCalledExactlyOnceWith(recipeId);
    });
});

describe('Lazy entitlement and nutrition actions', () => {
    it('reads current trial eligibility and only starts a trial on an explicit request', async () => {
        const created = { status: 'trialing' };
        const owner = { getOverview: vi.fn(() => of({ canStartPremiumTrial: true })), startPremiumTrial: vi.fn(() => of(created)) };
        TestBed.configureTestingModule({ providers: [...FEATURE_ACTION_PROVIDERS, { provide: PremiumBillingService, useValue: owner }] });
        const actions = TestBed.inject(PREMIUM_TRIAL_ACTIONS);

        const lookup = TestBed.inject(READ_SUBSCRIPTION_PLAN);
        expect(owner.getOverview).not.toHaveBeenCalled();
        expect(await firstValueFrom(lookup())).toEqual({ canStartPremiumTrial: true });
        expect(await firstValueFrom(actions.canStart())).toBe(true);
        expect(owner.startPremiumTrial).not.toHaveBeenCalled();
        expect(await firstValueFrom(actions.start())).toBe(created);
        owner.getOverview.mockReturnValueOnce(of({ canStartPremiumTrial: false }));
        expect(await firstValueFrom(actions.canStart())).toBe(false);
        expect(owner.startPremiumTrial).toHaveBeenCalledOnce();
    });

    it('updates the requested calorie target without adding fields owned by other goals', async () => {
        const request = { dailyCalorieTarget: 2150 };
        const owner = { updateGoals: vi.fn(() => of(null)) };
        TestBed.configureTestingModule({ providers: [...FEATURE_ACTION_PROVIDERS, { provide: GoalsService, useValue: owner }] });

        expect(await firstValueFrom(TestBed.inject(CALORIE_GOAL_ACTIONS).updateGoals(request))).toBeNull();
        expect(owner.updateGoals).toHaveBeenCalledExactlyOnceWith(request);
    });

    it('keeps the foreign USDA food key separate from the product key when linking and unlinking', async () => {
        const productId = entityId<'product'>('catalog-product');
        const externalFoodId = 123456;
        const fdcId = usdaFoodId(externalFoodId);
        const food = { fdcId };
        const owner = {
            getFoodDetail: vi.fn(() => of(food)),
            linkProduct: vi.fn(() => of(undefined)),
            unlinkProduct: vi.fn(() => of(undefined)),
        };
        TestBed.configureTestingModule({ providers: [...FEATURE_ACTION_PROVIDERS, { provide: UsdaService, useValue: owner }] });
        const actions = TestBed.inject(USDA_PRODUCT_LINK);

        expect(await firstValueFrom(actions.getFoodDetail(fdcId))).toBe(food);
        await firstValueFrom(actions.linkProduct(productId, fdcId, 'after-save'));
        await firstValueFrom(actions.unlinkProduct(productId, 'observed'));

        expect(owner.getFoodDetail).toHaveBeenCalledExactlyOnceWith(fdcId);
        expect(owner.linkProduct).toHaveBeenCalledExactlyOnceWith(productId, fdcId, 'after-save');
        expect(owner.unlinkProduct).toHaveBeenCalledExactlyOnceWith(productId, 'observed');
    });
});

describe('Meal picker capabilities', () => {
    const limit = 10;
    it('uses one overview per ingredient type without fetching a second list of favorites or full recipes', async () => {
        const products = { queryOverview: vi.fn(() => of({ recentItems: [], allProducts: { data: [] } })) };
        const recipes = { queryOverview: vi.fn(() => of({ recentItems: [], allRecipes: { data: [] } })) };
        TestBed.configureTestingModule({
            providers: [
                ...FEATURE_ACTION_PROVIDERS,
                { provide: ProductService, useValue: products },
                { provide: RecipeService, useValue: recipes },
            ],
        });
        const common = { page: 2, limit, recentLimit: 1, includePublic: false, filters: { search: 'milk' } };
        const productQuery = { ...common, favoritesOnly: true };
        const recipeQuery = { ...common, scope: 'favorites' as const, excludedRecipeId: 'recipe-1' };
        await firstValueFrom(TestBed.inject(INGREDIENT_PRODUCTS)(productQuery));
        await firstValueFrom(TestBed.inject(INGREDIENT_RECIPES)(recipeQuery));
        expect(products.queryOverview).toHaveBeenCalledExactlyOnceWith({ ...productQuery, favoriteLimit: 0 });
        expect(recipes.queryOverview).toHaveBeenCalledExactlyOnceWith({ ...recipeQuery, picker: true, favoriteLimit: 0 });
    });

    it('uses diary portions and the complete favorite product page, keeping external lookup independent', async () => {
        const barcode = '0012345678905';
        const recentItems = [{ lastPortionAmount: 90 }];
        const product = { id: entityId<'product'>('milk'), preferredPortionAmount: 125 };
        const allProducts = { data: [product] };
        const products = {
            getById: vi.fn(() => of(product)),
            queryOverview: vi.fn(() => of({ recentItems, allProducts })),
            query: vi.fn(() => of(allProducts)),
            queryByBarcode: vi.fn(() => of(allProducts)),
        };
        const searchByBarcode = vi.fn(() => of(null));
        TestBed.configureTestingModule({
            providers: [
                ...FEATURE_ACTION_PROVIDERS,
                { provide: ProductService, useValue: products },
                { provide: OpenFoodFactsService, useValue: { searchByBarcode } },
            ],
        });
        const picker = TestBed.inject(PRODUCT_PICKER);
        expect(await firstValueFrom(TestBed.inject(PRODUCT_LOOKUP)(product.id))).toBe(product);
        expect(products.getById).toHaveBeenCalledExactlyOnceWith(product.id);
        expect(await firstValueFrom(picker.recentPortions(limit))).toBe(recentItems);
        expect(products.queryOverview).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ repeatPortionsOnly: true, recentLimit: limit, favoriteLimit: 0 }),
        );
        expect(await firstValueFrom(picker.favorites(2, limit, 'Milk'))).toBe(allProducts);
        expect(products.queryOverview).toHaveBeenLastCalledWith(
            expect.objectContaining({ page: 2, limit, favoritesOnly: true, filters: { search: 'Milk' } }),
        );
        await firstValueFrom(picker.products(1, limit, 'Milk'));
        expect(products.query).toHaveBeenCalledExactlyOnceWith(1, limit, { search: 'Milk' }, true);
        await firstValueFrom(picker.byBarcode(barcode, 1, limit));
        expect(products.queryByBarcode).toHaveBeenCalledExactlyOnceWith(barcode, 1, limit);
        expect(searchByBarcode).not.toHaveBeenCalled();
        await firstValueFrom(TestBed.inject(EXTERNAL_BARCODE_LOOKUP)(barcode));
        expect(searchByBarcode).toHaveBeenCalledExactlyOnceWith(barcode);
    });

    it('forwards recipe scopes and searches the same public and owned recipes as the recipe selector', async () => {
        const allRecipes = { data: [] };
        const recipes = {
            queryOverview: vi.fn(() => of({ allRecipes })),
            queryForPicker: vi.fn(() => of(allRecipes)),
        };
        TestBed.configureTestingModule({ providers: [...FEATURE_ACTION_PROVIDERS, { provide: RecipeService, useValue: recipes }] });
        const picker = TestBed.inject(RECIPE_PICKER);
        expect(await firstValueFrom(picker.scoped('favorites', 2, limit, 'Pudding'))).toBe(allRecipes);
        expect(recipes.queryOverview).toHaveBeenCalledWith(
            expect.objectContaining({ scope: 'favorites', page: 2, limit, filters: { search: 'Pudding' } }),
        );
        expect(await firstValueFrom(picker.scoped('recent', 1, limit))).toBe(allRecipes);
        expect(recipes.queryOverview).toHaveBeenLastCalledWith(expect.objectContaining({ scope: 'recent', page: 1, limit }));
        await firstValueFrom(picker.recipes(1, limit, 'Pudding'));
        expect(recipes.queryForPicker).toHaveBeenCalledExactlyOnceWith(1, limit, { search: 'Pudding' }, true);
    });
});

describe('Lazy diary capabilities', () => {
    it('requests the chosen number of recent products only on subscription', async () => {
        const limit = 6;
        const recent = [{ id: entityId<'product'>('milk') }];
        const getRecent = vi.fn(() => of(recent));
        TestBed.configureTestingModule({ providers: [...FEATURE_ACTION_PROVIDERS, { provide: ProductService, useValue: { getRecent } }] });

        const request = TestBed.inject(RECENT_PRODUCTS)(limit);
        expect(getRecent).not.toHaveBeenCalled();
        expect(await firstValueFrom(request)).toBe(recent);
        expect(getRecent).toHaveBeenCalledExactlyOnceWith(limit);
    });

    it('passes the local day and time zone to the balance service on subscription', async () => {
        const day = new Date('2026-10-06T21:30:00Z');
        const balance = { calorieGoal: 1800, calories: 300, protein: 10, fat: 12, carbs: 50 };
        const remaining = vi.fn(() => of(balance));
        TestBed.configureTestingModule({
            providers: [...FEATURE_ACTION_PROVIDERS, { provide: DailyNutritionService, useValue: { remaining } }],
        });
        const request = TestBed.inject(DAILY_NUTRITION)(day, 'Europe/Berlin');
        expect(remaining).not.toHaveBeenCalled();
        expect(await firstValueFrom(request)).toEqual(balance);
        expect(remaining).toHaveBeenCalledExactlyOnceWith(day, 'Europe/Berlin');
    });
    it('forwards the creation key alongside an unchanged meal', async () => {
        const meal = { date: new Date('2026-10-06T21:30:00Z'), items: [], isNutritionAutoCalculated: false, manualCalories: 200 };
        const created = { id: entityId<'meal'>('created') };
        const create = vi.fn(() => of(created));
        TestBed.configureTestingModule({ providers: [...FEATURE_ACTION_PROVIDERS, { provide: MealService, useValue: { create } }] });
        expect(await firstValueFrom(TestBed.inject(MEAL_ACTIONS).create(meal, 'retry-key'))).toEqual(created);
        expect(create).toHaveBeenCalledExactlyOnceWith(meal, 'retry-key');
    });
});
