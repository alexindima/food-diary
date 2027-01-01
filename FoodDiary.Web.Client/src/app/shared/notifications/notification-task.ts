import { InjectionToken } from '@angular/core';
import type { Observable } from 'rxjs';

import type { ClientTask } from '../models/dietologist.data';
import type { UtcInstant } from '../models/semantics/date-value';

export type NextNotificationTask = (fromUtc: UtcInstant, toUtc: UtcInstant) => Observable<ClientTask | null>;

export const NEXT_NOTIFICATION_TASK = new InjectionToken<NextNotificationTask>('NEXT_NOTIFICATION_TASK');
