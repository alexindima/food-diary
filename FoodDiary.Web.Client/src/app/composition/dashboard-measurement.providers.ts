import { inject, Injector, type Provider, type Type } from '@angular/core';

import type { WaistEntriesService } from '../features/waist-history/api/waist-entries.service';
import { WAIST_MEASUREMENT_ACTIONS, type WaistMeasurementActions } from '../features/waist-history/contracts/waist-measurement-actions';
import type { WeightEntriesService } from '../features/weight-history/api/weight-entries.service';
import { WEIGHT_MEASUREMENT_ACTIONS, type WeightMeasurementActions } from '../features/weight-history/contracts/weight-measurement-actions';
import { lazyFeatureAction } from './lazy-feature-action';

// Only the lazy dashboard route needs these capabilities. Load the selected history API on first use.
export const DASHBOARD_MEASUREMENT_PROVIDERS: Provider[] = [
    {
        provide: WEIGHT_MEASUREMENT_ACTIONS,
        useFactory: (): WeightMeasurementActions => {
            const injector = inject(Injector);
            const loadAsync = async (): Promise<Type<WeightEntriesService>> => {
                const { WeightEntriesService } = await import('../features/weight-history/api/weight-entries.service');
                return WeightEntriesService;
            };
            return {
                recent: (dateTo, limit) => lazyFeatureAction(injector, loadAsync, service => service.getHistoryPage(dateTo, limit)),
                save: (payload, original) =>
                    lazyFeatureAction(injector, loadAsync, service =>
                        original === null ? service.create(payload) : service.update(original.id, payload, original.revision),
                    ),
            };
        },
    },
    {
        provide: WAIST_MEASUREMENT_ACTIONS,
        useFactory: (): WaistMeasurementActions => {
            const injector = inject(Injector);
            const loadAsync = async (): Promise<Type<WaistEntriesService>> => {
                const { WaistEntriesService } = await import('../features/waist-history/api/waist-entries.service');
                return WaistEntriesService;
            };
            return {
                recent: (dateTo, limit) => lazyFeatureAction(injector, loadAsync, service => service.getHistoryPage(dateTo, limit)),
                save: (payload, original) =>
                    lazyFeatureAction(injector, loadAsync, service =>
                        original === null ? service.create(payload) : service.update(original.id, payload, original.revision),
                    ),
            };
        },
    },
];
