import { inject, Injector, type Provider, type Type } from '@angular/core';

import type { CyclesService } from '../features/cycle-tracking/api/cycles.service';
import { CYCLE_CHECK_IN_ACTIONS, type CycleCheckInActions } from '../features/cycle-tracking/contracts/cycle-check-in-actions';
import { lazyFeatureAction } from './lazy-feature-action';

export const DASHBOARD_CYCLE_PROVIDERS: Provider[] = [
    {
        provide: CYCLE_CHECK_IN_ACTIONS,
        useFactory: (): CycleCheckInActions => {
            const injector = inject(Injector);
            const loadAsync = async (): Promise<Type<CyclesService>> => {
                const { CyclesService } = await import('../features/cycle-tracking/api/cycles.service');
                return CyclesService;
            };
            return {
                confirmPeriodStart: (profileId, date) =>
                    lazyFeatureAction(injector, loadAsync, service => service.confirmPeriodStart(profileId, date)),
                upsertDay: (profileId, payload) => lazyFeatureAction(injector, loadAsync, service => service.upsertDay(profileId, payload)),
            };
        },
    },
];
