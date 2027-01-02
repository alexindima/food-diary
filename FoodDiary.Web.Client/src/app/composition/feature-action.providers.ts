import { inject, type InjectionToken, Injector, type Provider, type Signal, type Type } from '@angular/core';
import { map, type Observable, Subject, tap } from 'rxjs';

import { PREMIUM_TRIAL_ACTIONS, type PremiumTrialActions } from '../components/shared/premium-required-dialog/premium-trial-actions';
import {
    DIETOLOGIST_RELATIONSHIP_ACTIONS,
    type DietologistRelationshipActions,
} from '../features/dietologist/contracts/relationship-actions';
import type { GoalsService } from '../features/goals/api/goals.service';
import { CALORIE_GOAL_ACTIONS } from '../features/goals/contracts/calorie-goal-actions';
import { NUTRITION_GOAL_LOOKUP, type NutritionGoalLookup } from '../features/goals/contracts/nutrition-goal-lookup';
import { PROFILE_GOAL_ACTIONS, type ProfileGoalActions } from '../features/goals/contracts/profile-goal-actions';
import { HYDRATION_ACTIONS, type HydrationActions } from '../features/hydration/contracts/hydration-actions';
import { FAVORITE_PRODUCTS, FAVORITE_RECIPES, type PortionActions } from '../features/meals/contracts/favorite-foods';
import { FAVORITE_MEAL_ACTIONS, type FavoriteMealActions, MEAL_ACTIONS, type MealActions } from '../features/meals/contracts/meal-actions';
import type { NutritionAssistantService } from '../features/nutrition-assistant/api/nutrition-assistant.service';
import {
    ASSISTANT_AVAILABLE,
    ASSISTANT_FEATURE,
    READ_ASSISTANT_CONSENT,
    type ReadAssistantConsent,
} from '../features/nutrition-assistant/contracts/assistant-availability';
import type { PremiumBillingService } from '../features/premium/api/premium-billing.service';
import type { ProductService } from '../features/products/api/product.service';
import {
    EXTERNAL_BARCODE_LOOKUP,
    type ExternalBarcodeLookup,
    INGREDIENT_PRODUCTS,
    type IngredientProducts,
    PRODUCT_LOOKUP,
    PRODUCT_PICKER,
    type ProductLookup,
    type ProductPicker,
    RECENT_PRODUCTS,
    type RecentProducts,
} from '../features/products/contracts/product-lookup';
import type { RecipeService } from '../features/recipes/api/recipe.service';
import {
    INGREDIENT_RECIPES,
    type IngredientRecipes,
    RECIPE_LOOKUP,
    RECIPE_PICKER,
    type RecipeLookup,
    type RecipePicker,
} from '../features/recipes/contracts/recipe-lookup';
import type { ClientTasksService } from '../features/recommendations/api/client-tasks.service';
import { DIARY_TASKS, type DiaryTasks } from '../features/recommendations/contracts/diary-tasks';
import { DAILY_NUTRITION, type DailyNutrition } from '../features/statistics/contracts/daily-nutrition';
import { USDA_PRODUCT_LINK, type UsdaProductLink } from '../features/usda/contracts/usda-product-link';
import { FeatureAccessService } from '../shared/api/feature-access.service';
import { type PlanLookup, READ_SUBSCRIPTION_PLAN } from '../shared/auth/subscription-plan.service';
import type { ClientTask } from '../shared/models/dietologist.data';
import type { FavoriteProduct } from '../shared/models/product.data';
import type { FavoriteRecipe } from '../shared/models/recipe.data';
import { entityId } from '../shared/models/semantics/entity-id';
import { NEXT_NOTIFICATION_TASK, type NextNotificationTask } from '../shared/notifications/notification-task';
import { lazyFeatureAction } from './lazy-feature-action';

async function loadClientTasksAsync(): Promise<Type<ClientTasksService>> {
    const { ClientTasksService } = await import('../features/recommendations/api/client-tasks.service');
    return ClientTasksService;
}

async function loadGoalsAsync(): Promise<Type<GoalsService>> {
    const { GoalsService } = await import('../features/goals/api/goals.service');
    return GoalsService;
}

async function loadBillingAsync(): Promise<Type<PremiumBillingService>> {
    const { PremiumBillingService } = await import('../features/premium/api/premium-billing.service');
    return PremiumBillingService;
}

async function loadProductsAsync(): Promise<Type<ProductService>> {
    const { ProductService } = await import('../features/products/api/product.service');
    return ProductService;
}

async function loadRecipesAsync(): Promise<Type<RecipeService>> {
    const { RecipeService } = await import('../features/recipes/api/recipe.service');
    return RecipeService;
}

type RunAction<T> = <R>(invoke: (service: T) => Observable<R>) => Observable<R>;
function provideFeatureActions<T, A>(provide: InjectionToken<A>, load: () => Promise<Type<T>>, bind: (run: RunAction<T>) => A): Provider {
    return {
        provide,
        useFactory: (): A => {
            const injector = inject(Injector);
            return bind(invoke => lazyFeatureAction(injector, load, invoke));
        },
    };
}
// Bind capabilities to their owning implementation only at the composition root.
export const FEATURE_ACTION_PROVIDERS: Provider[] = [
    provideFeatureActions(
        FAVORITE_PRODUCTS,
        async () => {
            const { FavoriteProductService } = await import('../features/products/api/favorite-product.service');
            return FavoriteProductService;
        },
        (run): PortionActions<FavoriteProduct> => ({
            page: (page, limit, search) => run(api => api.getPage(page, limit, search)),
            save: (row, amount) =>
                run(api =>
                    api.update(row.id, null, amount, { expectedMeasurementRevision: row.measurementRevision ?? 0, preserveName: true }),
                ),
            remove: row => run(api => api.remove(row.id)),
            restore: row =>
                run(api =>
                    api.add(
                        row.productId,
                        row.name ?? undefined,
                        row.hasPreferredPortion === true ? row.preferredPortionAmount : undefined,
                        row.measurementRevision ?? 0,
                    ),
                ),
        }),
    ),
    provideFeatureActions(
        FAVORITE_RECIPES,
        async () => {
            const { FavoriteRecipeService } = await import('../features/recipes/api/favorite-recipe.service');
            return FavoriteRecipeService;
        },
        (run): PortionActions<FavoriteRecipe> => ({
            page: (page, limit, search) => run(api => api.getPage(page, limit, search)),
            save: (row, amount) => run(api => api.update(row.id, amount, row.servingRevision ?? '')),
            remove: row => run(api => api.remove(row.id)),
            restore: row =>
                run(api =>
                    api.add(row.recipeId, row.name ?? undefined, row.preferredServings ?? undefined, row.servingRevision ?? undefined),
                ),
        }),
    ),
    provideFeatureActions(
        NEXT_NOTIFICATION_TASK,
        loadClientTasksAsync,
        (run): NextNotificationTask =>
            (fromUtc, toUtc) =>
                run(service => service.getPage(1, { archived: false, openOnly: true, fromUtc, toUtc }, 1, { silent: true })).pipe(
                    map(tasks => tasks[0] ?? null),
                ),
    ),
    provideFeatureActions(DIARY_TASKS, loadClientTasksAsync, (run): DiaryTasks => {
        // The undo toast can outlive the diary. Emit successful changes only, without replaying prior users' tasks.
        const changed = new Subject<ClientTask>();
        const publish = tap<ClientTask>(task => {
            changed.next(task);
        });
        return {
            changed$: changed.asObservable(),
            getDay: diaryDate => run(service => service.getMyTasks({ diaryDate, archived: false })),
            getTask: taskId => run(service => service.getPage(1, { taskId, archived: false }, 1)).pipe(map(tasks => tasks[0] ?? null)),
            complete: (id, mealId, expectedStatusChangedAtUtc) =>
                run(service => service.changeStatus(id, 'Completed', { mealId, expectedStatusChangedAtUtc })).pipe(publish),
            reopen: (id, expectedStatusChangedAtUtc) =>
                run(service => service.changeStatus(id, 'Open', { expectedStatusChangedAtUtc })).pipe(publish),
        };
    }),
    {
        provide: ASSISTANT_AVAILABLE,
        useFactory: (): Signal<boolean> => inject(FeatureAccessService).enabled(ASSISTANT_FEATURE),
    },
    provideFeatureActions(
        READ_ASSISTANT_CONSENT,
        async (): Promise<Type<NutritionAssistantService>> => {
            const { NutritionAssistantService } = await import('../features/nutrition-assistant/api/nutrition-assistant.service');
            return NutritionAssistantService;
        },
        (run): ReadAssistantConsent =>
            () =>
                run(service => service.readConsent()),
    ),
    provideFeatureActions(
        READ_SUBSCRIPTION_PLAN,
        loadBillingAsync,
        (run): PlanLookup =>
            () =>
                run(service => service.getOverview()),
    ),
    provideFeatureActions(PREMIUM_TRIAL_ACTIONS, loadBillingAsync, (run): PremiumTrialActions => ({
        canStart: () => run(service => service.getOverview().pipe(map(overview => overview.canStartPremiumTrial))),
        start: () => run(service => service.startPremiumTrial()),
    })),
    provideFeatureActions(
        RECENT_PRODUCTS,
        loadProductsAsync,
        (run): RecentProducts =>
            limit =>
                run(service => service.getRecent(limit)),
    ),
    provideFeatureActions(
        INGREDIENT_PRODUCTS,
        loadProductsAsync,
        (run): IngredientProducts =>
            query =>
                run(service => service.queryOverview({ ...query, favoriteLimit: 0 })),
    ),
    provideFeatureActions(
        INGREDIENT_RECIPES,
        loadRecipesAsync,
        (run): IngredientRecipes =>
            query =>
                run(service => service.queryOverview({ ...query, picker: true, favoriteLimit: 0 })),
    ),
    provideFeatureActions(
        PRODUCT_LOOKUP,
        loadProductsAsync,
        (run): ProductLookup =>
            id =>
                run(service => service.getById(id)),
    ),
    provideFeatureActions(PRODUCT_PICKER, loadProductsAsync, (run): ProductPicker => ({
        recentPortions: limit =>
            run(service =>
                service.queryOverview({ page: 1, limit: 1, repeatPortionsOnly: true, recentLimit: limit, favoriteLimit: 0 }),
            ).pipe(map(result => result.recentItems)),
        favorites: (page, limit, search) =>
            run(service =>
                service.queryOverview({ page, limit, filters: { search }, favoritesOnly: true, recentLimit: 1, favoriteLimit: 0 }),
            ).pipe(map(result => result.allProducts)),
        products: (page, limit, search) => run(service => service.query(page, limit, { search }, true)),
        byBarcode: (barcode, page, limit) => run(service => service.queryByBarcode(barcode, page, limit)),
    })),
    provideFeatureActions(
        EXTERNAL_BARCODE_LOOKUP,
        async () => {
            const { OpenFoodFactsService } = await import('../features/products/api/open-food-facts.service');
            return OpenFoodFactsService;
        },
        (run): ExternalBarcodeLookup =>
            barcode =>
                run(service => service.searchByBarcode(barcode)),
    ),
    provideFeatureActions(RECIPE_LOOKUP, loadRecipesAsync, (run): RecipeLookup => ({
        getById: id => run(service => service.getById(entityId<'recipe'>(id))),
    })),
    provideFeatureActions(RECIPE_PICKER, loadRecipesAsync, (run): RecipePicker => ({
        scoped: (scope, page, limit, search) =>
            run(service => service.queryOverview({ page, limit, filters: { search }, scope, recentLimit: 1, favoriteLimit: 0 })).pipe(
                map(result => result.allRecipes),
            ),
        recipes: (page, limit, search) => run(service => service.queryForPicker(page, limit, { search }, true)),
    })),
    provideFeatureActions(
        DAILY_NUTRITION,
        async () => {
            const { DailyNutritionService } = await import('../features/statistics/lib/daily-nutrition.service');
            return DailyNutritionService;
        },
        (run): DailyNutrition =>
            (day, zone) =>
                run(service => service.remaining(day, zone)),
    ),
    provideFeatureActions(
        MEAL_ACTIONS,
        async () => {
            const { MealService } = await import('../features/meals/api/meal.service');
            return MealService;
        },
        (run): MealActions => ({
            getById: id => run(service => service.getById(id)),
            create: (data, key) => run(service => service.create(data, key)),
            deleteById: (id, expectedRevision) => run(service => service.deleteById(id, expectedRevision)),
        }),
    ),
    provideFeatureActions(
        FAVORITE_MEAL_ACTIONS,
        async () => {
            const { FavoriteMealService } = await import('../features/meals/api/favorite-meal.service');
            return FavoriteMealService;
        },
        (run): FavoriteMealActions => ({
            getLookupPage: mealIds => run(service => service.getLookupPage(mealIds)),
            add: mealId => run(service => service.add(mealId)),
            remove: id => run(service => service.remove(id)),
        }),
    ),
    provideFeatureActions(
        HYDRATION_ACTIONS,
        async () => {
            const { HydrationService } = await import('../features/hydration/api/hydration.service');
            return HydrationService;
        },
        (run): HydrationActions => ({
            getEntriesUtc: dateUtc => run(service => service.getEntriesUtc(dateUtc)),
            addEntry: (amountMl, timestampUtc) => run(service => service.addEntry(amountMl, timestampUtc)),
            deleteEntry: id => run(service => service.deleteEntry(id)),
        }),
    ),
    provideFeatureActions(PROFILE_GOAL_ACTIONS, loadGoalsAsync, (run): ProfileGoalActions => ({
        updateGoals: request => run(service => service.updateGoals(request)),
    })),
    { provide: CALORIE_GOAL_ACTIONS, useExisting: PROFILE_GOAL_ACTIONS },
    provideFeatureActions(
        NUTRITION_GOAL_LOOKUP,
        loadGoalsAsync,
        (run): NutritionGoalLookup =>
            () =>
                run(service => service.getGoals()),
    ),
    provideFeatureActions(
        USDA_PRODUCT_LINK,
        async () => {
            const { UsdaService } = await import('../features/usda/api/usda.service');
            return UsdaService;
        },
        (run): UsdaProductLink => ({
            getFoodDetail: fdcId => run(service => service.getFoodDetail(fdcId)),
            linkProduct: (productId, fdcId, expectedRevision) => run(service => service.linkProduct(productId, fdcId, expectedRevision)),
            unlinkProduct: (productId, expectedRevision) => run(service => service.unlinkProduct(productId, expectedRevision)),
        }),
    ),
    provideFeatureActions(
        DIETOLOGIST_RELATIONSHIP_ACTIONS,
        async () => {
            const { DietologistFacade } = await import('../features/dietologist/lib/dietologist.facade');
            return DietologistFacade;
        },
        (run): DietologistRelationshipActions => ({
            getRelationship: () => run(service => service.getRelationship()),
            invite: request => run(service => service.invite(request)),
            updatePermissions: (id, expected, permissions) => run(service => service.updatePermissions(id, expected, permissions)),
            revokeRelationship: id => run(service => service.revokeRelationship(id)),
        }),
    ),
];
