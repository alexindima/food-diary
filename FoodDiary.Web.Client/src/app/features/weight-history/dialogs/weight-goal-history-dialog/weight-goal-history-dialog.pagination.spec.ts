import { signal } from '@angular/core';
import { describe } from 'vitest';

import { registerGoalPaginationTests } from '../../../../../testing/measurement-dialog-pagination.contract';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import type { WeightGoalHistoryItem } from '../../../../shared/models/user.data';
import { WeightHistoryFacade } from '../../lib/weight-history.facade';
import { WeightGoalHistoryDialogComponent } from './weight-goal-history-dialog';

const CURRENT_MEASUREMENT = 80;

const active: WeightGoalHistoryItem = {
    id: entityId<'weight-goal'>('active'),
    startWeightKg: 90,
    targetWeightKg: 70,
    endWeightKg: null,
    startedAtUtc: utcInstant('2026-08-01'),
    endedAtUtc: null,
    status: 'Active',
};
const closed: WeightGoalHistoryItem = {
    ...active,
    id: entityId<'weight-goal'>('closed'),
    status: 'Cancelled',
    endedAtUtc: utcInstant('2026-08-01'),
};

describe('Weight history pagination wiring', () => {
    registerGoalPaginationTests<WeightGoalHistoryItem>({
        dialog: WeightGoalHistoryDialogComponent,
        facade: WeightHistoryFacade,
        signals: () => ({
            weightGoalHistory: signal([active, closed]),
            latestWeight: signal(CURRENT_MEASUREMENT),
            desiredWeightSaveVersion: signal(0),
        }),
        closed,
        older: { ...closed, id: entityId<'weight-goal'>('older') },
        activeLabel: 'WEIGHT_HISTORY.GOAL_STATUS_ACTIVE',
    });
});
