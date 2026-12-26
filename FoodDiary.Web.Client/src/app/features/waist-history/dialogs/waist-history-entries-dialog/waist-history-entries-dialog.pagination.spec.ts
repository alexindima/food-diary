import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { describe } from 'vitest';

import { registerEntryPaginationTests } from '../../../../../testing/measurement-dialog-pagination.contract';
import { calendarDate } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import type { WaistEntry } from '../../../../shared/models/waist-entry.data';
import { WaistHistoryFacade } from '../../lib/waist-history.facade';
import { WaistHistoryEntriesDialogComponent, type WaistHistoryEntriesDialogData } from './waist-history-entries-dialog';

const PAGE_SIZE = 20;
const BASE_MEASUREMENT = 80;
const FETCH_SIZE = PAGE_SIZE + 1;

function page(): WaistEntry[] {
    return Array.from({ length: FETCH_SIZE }, (_, index) => ({
        revision: 'original-revision',
        id: entityId<'waist-entry'>(String(index)),
        userId: entityId<'user'>('u'),
        date: calendarDate(`2026-09-${String(FETCH_SIZE - index).padStart(2, '0')}`),
        circumferenceCm: BASE_MEASUREMENT + index,
    }));
}

describe('Waist measurement dialog pagination', () => {
    registerEntryPaginationTests<WaistEntry>({
        dialog: WaistHistoryEntriesDialogComponent,
        facade: WaistHistoryFacade,
        providers: [
            {
                provide: FD_UI_DIALOG_DATA,
                useValue: { currentWaist: BASE_MEASUREMENT, desiredWaistCm: 75 } satisfies WaistHistoryEntriesDialogData,
            },
        ],
        title: 'shows 20 rows with the last delta, then appends the final row and passes it to editing',
        entries: page,
        nextDate: '2026-09-01',
        changeSelector: '.waist-history-page__entry-change',
        editLabel: 'WAIST_HISTORY.EDIT',
        unit: 'GENERAL.UNITS.CM',
    });
});
