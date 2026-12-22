import { InjectionToken } from '@angular/core';
import type { Observable } from 'rxjs';

import type { CalendarDate } from '../../../shared/models/semantics/date-value';
import type { CreateWaistEntryPayload, WaistEntry } from '../../../shared/models/waist-entry.data';
import { MAX_WAIST_CM, MIN_WAIST_CM, WAIST_INPUT_FRACTION_DIGITS } from '../lib/waist-history.constants';

export const WAIST_MEASUREMENT_LIMITS = { min: MIN_WAIST_CM, max: MAX_WAIST_CM, digits: WAIST_INPUT_FRACTION_DIGITS } as const;

export type WaistMeasurementActions = {
    recent: (dateTo: CalendarDate, limit: number) => Observable<WaistEntry[]>;
    save: (payload: CreateWaistEntryPayload, original: Pick<WaistEntry, 'id' | 'revision'> | null) => Observable<WaistEntry>;
};

export const WAIST_MEASUREMENT_ACTIONS = new InjectionToken<WaistMeasurementActions>('WaistMeasurementActions');
