import { inject, Injector, type Provider, type Type } from '@angular/core';

import type { FastingService } from '../features/fasting/api/fasting.service';
import { FASTING_CHECK_IN_ACTIONS, type FastingCheckInActions } from '../features/fasting/contracts/fasting-check-in-actions';
import { lazyFeatureAction } from './lazy-feature-action';

export const DASHBOARD_FASTING_PROVIDERS: Provider[] = [
    {
        provide: FASTING_CHECK_IN_ACTIONS,
        useFactory: (): FastingCheckInActions => {
            const injector = inject(Injector);
            const loadAsync = async (): Promise<Type<FastingService>> => {
                const { FastingService } = await import('../features/fasting/api/fasting.service');
                return FastingService;
            };
            return {
                save: (ratings, id, count) =>
                    lazyFeatureAction(injector, loadAsync, service =>
                        service.updateCheckIn({ ...ratings, symptoms: [], checkInNotes: null }, id, count),
                    ),
            };
        },
    },
];
