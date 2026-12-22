import { InjectionToken } from '@angular/core';
import type { Observable } from 'rxjs';

import type { CalendarDate } from '../../../shared/models/semantics/date-value';
import type { CreateWeightEntryPayload, WeightEntry } from '../../../shared/models/weight-entry.data';
import { MAX_WEIGHT_KG, MIN_WEIGHT_KG, WEIGHT_INPUT_FRACTION_DIGITS } from '../lib/weight-history.constants';

export const WEIGHT_MEASUREMENT_LIMITS = { min: MIN_WEIGHT_KG, max: MAX_WEIGHT_KG, digits: WEIGHT_INPUT_FRACTION_DIGITS } as const;

export type WeightMeasurementActions = {
    recent: (dateTo: CalendarDate, limit: number) => Observable<WeightEntry[]>;
    save: (payload: CreateWeightEntryPayload, original: Pick<WeightEntry, 'id' | 'revision'> | null) => Observable<WeightEntry>;
};

export const WEIGHT_MEASUREMENT_ACTIONS = new InjectionToken<WeightMeasurementActions>('WeightMeasurementActions');
