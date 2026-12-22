import { InjectionToken } from '@angular/core';
import type { Observable } from 'rxjs';

import type { FastingSession, UpdateFastingCheckInPayload } from '../../../shared/models/fasting.data';

export type FastingRatings = Pick<UpdateFastingCheckInPayload, 'hungerLevel' | 'energyLevel' | 'moodLevel'>;
export type FastingCheckInActions = {
    save: (ratings: FastingRatings, expectedSessionId: FastingSession['id'], expectedCheckInCount: number) => Observable<FastingSession>;
};

export const FASTING_CHECK_IN_ACTIONS = new InjectionToken<FastingCheckInActions>('FastingCheckInActions');
