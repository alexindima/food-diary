import { inject, Injector, type Provider, type Type } from '@angular/core';
import { map } from 'rxjs';

import { PREMIUM_TRIAL_ACTIONS, type PremiumTrialActions } from '../components/shared/premium-required-dialog/premium-trial-actions';
import {
    DIETOLOGIST_RELATIONSHIP_ACTIONS,
    type DietologistRelationshipActions,
} from '../features/dietologist/contracts/relationship-actions';
import type { DietologistFacade } from '../features/dietologist/lib/dietologist.facade';
import type { GoalsService } from '../features/goals/api/goals.service';
import { CALORIE_GOAL_ACTIONS } from '../features/goals/contracts/calorie-goal-actions';
import { PROFILE_GOAL_ACTIONS, type ProfileGoalActions } from '../features/goals/contracts/profile-goal-actions';
import type { HydrationService } from '../features/hydration/api/hydration.service';
import { HYDRATION_ACTIONS, type HydrationActions } from '../features/hydration/contracts/hydration-actions';
import type { FavoriteMealService } from '../features/meals/api/favorite-meal.service';
import type { MealService } from '../features/meals/api/meal.service';
import { FAVORITE_MEAL_ACTIONS, type FavoriteMealActions, MEAL_ACTIONS, type MealActions } from '../features/meals/contracts/meal-actions';
import type { PremiumBillingService } from '../features/premium/api/premium-billing.service';
import type { RecipeService } from '../features/recipes/api/recipe.service';
import { RECIPE_LOOKUP, type RecipeLookup } from '../features/recipes/contracts/recipe-lookup';
import type { UsdaService } from '../features/usda/api/usda.service';
import { USDA_PRODUCT_LINK, type UsdaProductLink } from '../features/usda/contracts/usda-product-link';
import { type PlanLookup, READ_SUBSCRIPTION_PLAN } from '../shared/auth/subscription-plan.service';
import { entityId } from '../shared/models/semantics/entity-id';
import { lazyFeatureAction } from './lazy-feature-action';

async function loadBillingAsync(): Promise<Type<PremiumBillingService>> {
    const { PremiumBillingService } = await import('../features/premium/api/premium-billing.service');
    return PremiumBillingService;
}

// Bind capabilities to their owning implementation only at the composition root.
export const FEATURE_ACTION_PROVIDERS: Provider[] = [
    {
        provide: READ_SUBSCRIPTION_PLAN,
        useFactory: (): PlanLookup => {
            const injector = inject(Injector);
            return () => lazyFeatureAction(injector, loadBillingAsync, service => service.getOverview());
        },
    },
    {
        provide: PREMIUM_TRIAL_ACTIONS,
        useFactory: (): PremiumTrialActions => {
            const injector = inject(Injector);
            return {
                canStart: () =>
                    lazyFeatureAction(injector, loadBillingAsync, service =>
                        service.getOverview().pipe(map(overview => overview.canStartPremiumTrial)),
                    ),
                start: () => lazyFeatureAction(injector, loadBillingAsync, service => service.startPremiumTrial()),
            };
        },
    },
    {
        provide: RECIPE_LOOKUP,
        useFactory: (): RecipeLookup => {
            const injector = inject(Injector);
            const loadAsync = async (): Promise<Type<RecipeService>> => {
                const { RecipeService } = await import('../features/recipes/api/recipe.service');
                return RecipeService;
            };
            return { getById: id => lazyFeatureAction(injector, loadAsync, service => service.getById(entityId<'recipe'>(id))) };
        },
    },
    {
        provide: MEAL_ACTIONS,
        useFactory: (): MealActions => {
            const injector = inject(Injector);
            const loadAsync = async (): Promise<Type<MealService>> => {
                const { MealService } = await import('../features/meals/api/meal.service');
                return MealService;
            };
            return {
                repeat: (id, date, mealType) => lazyFeatureAction(injector, loadAsync, service => service.repeat(id, date, mealType)),
                deleteById: id => lazyFeatureAction(injector, loadAsync, service => service.deleteById(id)),
            };
        },
    },
    {
        provide: FAVORITE_MEAL_ACTIONS,
        useFactory: (): FavoriteMealActions => {
            const injector = inject(Injector);
            const loadAsync = async (): Promise<Type<FavoriteMealService>> => {
                const { FavoriteMealService } = await import('../features/meals/api/favorite-meal.service');
                return FavoriteMealService;
            };
            return {
                getLookupPage: () => lazyFeatureAction(injector, loadAsync, service => service.getLookupPage()),
                add: mealId => lazyFeatureAction(injector, loadAsync, service => service.add(mealId)),
                remove: id => lazyFeatureAction(injector, loadAsync, service => service.remove(id)),
            };
        },
    },
    {
        provide: HYDRATION_ACTIONS,
        useFactory: (): HydrationActions => {
            const injector = inject(Injector);
            const loadAsync = async (): Promise<Type<HydrationService>> => {
                const { HydrationService } = await import('../features/hydration/api/hydration.service');
                return HydrationService;
            };
            return {
                getEntriesUtc: dateUtc => lazyFeatureAction(injector, loadAsync, service => service.getEntriesUtc(dateUtc)),
                addEntry: (amountMl, timestampUtc) =>
                    lazyFeatureAction(injector, loadAsync, service => service.addEntry(amountMl, timestampUtc)),
                deleteEntry: id => lazyFeatureAction(injector, loadAsync, service => service.deleteEntry(id)),
            };
        },
    },
    {
        provide: PROFILE_GOAL_ACTIONS,
        useFactory: (): ProfileGoalActions => {
            const injector = inject(Injector);
            const loadAsync = async (): Promise<Type<GoalsService>> => {
                const { GoalsService } = await import('../features/goals/api/goals.service');
                return GoalsService;
            };
            return { updateGoals: request => lazyFeatureAction(injector, loadAsync, service => service.updateGoals(request)) };
        },
    },
    { provide: CALORIE_GOAL_ACTIONS, useExisting: PROFILE_GOAL_ACTIONS },
    {
        provide: USDA_PRODUCT_LINK,
        useFactory: (): UsdaProductLink => {
            const injector = inject(Injector);
            const loadAsync = async (): Promise<Type<UsdaService>> => {
                const { UsdaService } = await import('../features/usda/api/usda.service');
                return UsdaService;
            };
            return {
                getFoodDetail: fdcId => lazyFeatureAction(injector, loadAsync, service => service.getFoodDetail(fdcId)),
                linkProduct: (productId, fdcId, expectedRevision) =>
                    lazyFeatureAction(injector, loadAsync, service => service.linkProduct(productId, fdcId, expectedRevision)),
                unlinkProduct: (productId, expectedRevision) =>
                    lazyFeatureAction(injector, loadAsync, service => service.unlinkProduct(productId, expectedRevision)),
            };
        },
    },
    {
        provide: DIETOLOGIST_RELATIONSHIP_ACTIONS,
        useFactory: (): DietologistRelationshipActions => {
            const injector = inject(Injector);
            const loadAsync = async (): Promise<Type<DietologistFacade>> => {
                const { DietologistFacade } = await import('../features/dietologist/lib/dietologist.facade');
                return DietologistFacade;
            };
            return {
                getRelationship: () => lazyFeatureAction(injector, loadAsync, service => service.getRelationship()),
                invite: request => lazyFeatureAction(injector, loadAsync, service => service.invite(request)),
                updatePermissions: (id, expected, permissions) =>
                    lazyFeatureAction(injector, loadAsync, service => service.updatePermissions(id, expected, permissions)),
                revokeRelationship: id => lazyFeatureAction(injector, loadAsync, service => service.revokeRelationship(id)),
            };
        },
    },
];
