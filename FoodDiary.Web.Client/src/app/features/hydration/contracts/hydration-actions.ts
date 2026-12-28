import { InjectionToken } from '@angular/core';
import type { Observable } from 'rxjs';

import type { HydrationEntry } from '../../../shared/models/hydration.data';
import type { CalendarDate } from '../../../shared/models/semantics/date-value';
import type { HydrationEntryId } from '../../../shared/models/semantics/entity-id';

export type HydrationActions = {
    getEntriesUtc: (dateUtc: CalendarDate) => Observable<HydrationEntry[]>;
    addEntry: (amountMl: number, timestampUtc: Date) => Observable<HydrationEntry>;
    deleteEntry: (id: HydrationEntryId) => Observable<void>;
};

export const HYDRATION_ACTIONS = new InjectionToken<HydrationActions>('HydrationActions');
