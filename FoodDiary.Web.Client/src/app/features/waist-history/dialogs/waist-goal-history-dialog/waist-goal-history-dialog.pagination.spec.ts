import { signal } from '@angular/core';
import { describe } from 'vitest';

import { registerGoalPaginationTests } from '../../../../../testing/measurement-dialog-pagination.contract';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import type { WaistGoalHistoryItem } from '../../../../shared/models/user.data';
import { WaistHistoryFacade } from '../../lib/waist-history.facade';
import { WaistGoalHistoryDialogComponent } from './waist-goal-history-dialog';

const CURRENT_MEASUREMENT = 80;

const active: WaistGoalHistoryItem = {
    id: entityId<'waist-goal'>('active'),
    startWaistCm: 90,
    targetWaistCm: 70,
    endWaistCm: null,
    startedAtUtc: utcInstant('2026-08-01'),
    endedAtUtc: null,
    status: 'Active',
};
const closed: WaistGoalHistoryItem = {
    ...active,
    id: entityId<'waist-goal'>('closed'),
    status: 'Cancelled',
    endedAtUtc: utcInstant('2026-08-01'),
};

describe('Waist history pagination wiring', () => {
    registerGoalPaginationTests<WaistGoalHistoryItem>({
        dialog: WaistGoalHistoryDialogComponent,
        facade: WaistHistoryFacade,
        signals: () => ({
            waistGoalHistory: signal([active, closed]),
            latestWaist: signal(CURRENT_MEASUREMENT),
            desiredWaistSaveVersion: signal(0),
        }),
        closed,
        older: { ...closed, id: entityId<'waist-goal'>('older') },
        activeLabel: 'WAIST_HISTORY.GOAL_STATUS_ACTIVE',
    });
});
