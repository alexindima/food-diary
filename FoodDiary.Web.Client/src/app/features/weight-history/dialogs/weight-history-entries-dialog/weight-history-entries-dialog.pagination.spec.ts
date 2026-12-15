import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { describe } from 'vitest';

import { registerEntryPaginationTests } from '../../../../../testing/measurement-dialog-pagination.contract';
import { calendarDate } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import type { WeightEntry } from '../../../../shared/models/weight-entry.data';
import { WeightHistoryFacade } from '../../lib/weight-history.facade';
import { WeightHistoryEntriesDialogComponent, type WeightHistoryEntriesDialogData } from './weight-history-entries-dialog';

const PAGE_SIZE = 20;
const BASE_MEASUREMENT = 80;
const FETCH_SIZE = PAGE_SIZE + 1;

function page(): WeightEntry[] {
    return Array.from({ length: FETCH_SIZE }, (_, index) => {
        const day = index === PAGE_SIZE ? '2025-12-31' : `2026-01-${String(PAGE_SIZE - index).padStart(2, '0')}`;
        return {
            revision: 'original-revision',
            id: entityId<'weight-entry'>(String(index)),
            userId: entityId<'user'>('u'),
            date: calendarDate(`${day}T00:00:00Z`),
            weightKg: BASE_MEASUREMENT + index,
        };
    });
}

describe('Weight measurement dialog pagination', () => {
    registerEntryPaginationTests<WeightEntry>({
        dialog: WeightHistoryEntriesDialogComponent,
        facade: WeightHistoryFacade,
        providers: [
            { provide: FD_UI_DIALOG_DATA, useValue: { currentWeight: 80, desiredWeightKg: 75 } satisfies WeightHistoryEntriesDialogData },
        ],
        title: 'keeps the last delta across New Year and lets the user load and edit the December entry',
        entries: page,
        nextDate: '2025-12-31',
        changeSelector: '.weight-history-page__entry-change',
        editLabel: 'WEIGHT_HISTORY.EDIT',
        unit: 'GENERAL.UNITS.KG',
    });
});
