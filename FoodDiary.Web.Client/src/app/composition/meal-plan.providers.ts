import { inject, Injector, type Provider, type Type } from '@angular/core';

import type { PlannedMealService } from '../features/meals/api/planned-meal.service';
import { PLANNED_MEAL_ACTIONS, type PlannedMealActions } from '../features/meals/contracts/planned-meal-actions';
import { lazyFeatureAction } from './lazy-feature-action';

export const MEAL_PLAN_PROVIDERS: Provider[] = [
    {
        provide: PLANNED_MEAL_ACTIONS,
        useFactory: (): PlannedMealActions => {
            const injector = inject(Injector);
            const loadAsync = async (): Promise<Type<PlannedMealService>> => {
                const { PlannedMealService } = await import('../features/meals/api/planned-meal.service');
                return PlannedMealService;
            };
            return {
                list: (date, toDate) => lazyFeatureAction(injector, loadAsync, service => service.list(date, toDate)),
                create: input => lazyFeatureAction(injector, loadAsync, service => service.create(input)),
                update: (entry, servings) => lazyFeatureAction(injector, loadAsync, service => service.update(entry, servings)),
                listProducts: (date, toDate) => lazyFeatureAction(injector, loadAsync, service => service.listProducts(date, toDate)),
                createProduct: input => lazyFeatureAction(injector, loadAsync, service => service.createProduct(input)),
                updateProduct: (entry, amount) => lazyFeatureAction(injector, loadAsync, service => service.updateProduct(entry, amount)),
                remove: entry => lazyFeatureAction(injector, loadAsync, service => service.remove(entry)),
            };
        },
    },
];
