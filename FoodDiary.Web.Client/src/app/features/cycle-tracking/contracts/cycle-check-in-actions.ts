import { InjectionToken } from '@angular/core';
import type { Observable } from 'rxjs';

import type { CycleLogDay, CycleResponse, UpsertCycleDayPayload } from '../../../shared/models/cycle.data';
import type { CalendarDate } from '../../../shared/models/semantics/date-value';
import type { CycleProfileId } from '../../../shared/models/semantics/entity-id';

export type CycleCheckInActions = {
    confirmPeriodStart: (profileId: CycleProfileId, date: CalendarDate) => Observable<CycleResponse>;
    upsertDay: (profileId: CycleProfileId, payload: UpsertCycleDayPayload) => Observable<CycleLogDay>;
};

export const CYCLE_CHECK_IN_ACTIONS = new InjectionToken<CycleCheckInActions>('CycleCheckInActions');
