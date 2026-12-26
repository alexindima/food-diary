import type { DestroyRef, WritableSignal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize, type Observable } from 'rxjs';

import type { ExportService } from '../../../shared/api/export.service';
import { formatDateInputValue } from '../../../shared/lib/local-date.utils';
import type { CycleResponse } from '../../../shared/models/cycle.data';
import { type CycleExportRange, defaultCycleExportRange } from './cycle-export-range';
import { toCycleDateKey } from './cycle-tracking.mapper';

export function requestCycleExport(
    service: Pick<ExportService, 'exportCycle' | 'exportSensitiveCycle'>,
    { dateFrom, dateTo }: CycleExportRange,
    currentPassword?: string,
): Observable<void> {
    const range = { dateFrom, dateTo, timeZoneOffsetMinutes: -new Date().getTimezoneOffset() };
    return currentPassword === undefined ? service.exportCycle(range) : service.exportSensitiveCycle({ ...range, currentPassword });
}

export function runCycleExport(
    state: { cycle: CycleResponse | null; exporting: WritableSignal<boolean>; error: WritableSignal<string | null> },
    service: Pick<ExportService, 'exportCycle' | 'exportSensitiveCycle'>,
    destroyRef: DestroyRef,
    options: { currentPassword?: string; range?: CycleExportRange } = {},
): void {
    const { cycle, exporting } = state;
    const { currentPassword, range: selectedRange } = options;
    if (currentPassword === '' || cycle === null || exporting()) {
        return;
    }

    const range = selectedRange ?? defaultCycleExportRange(toCycleDateKey(cycle.trackingStartDate), formatDateInputValue(new Date()));
    state.error.set(null);
    exporting.set(true);
    requestCycleExport(service, range, currentPassword)
        .pipe(
            finalize(() => {
                exporting.set(false);
            }),
            takeUntilDestroyed(destroyRef),
        )
        .subscribe({
            error: () => {
                state.error.set(currentPassword === undefined ? 'CYCLE_TRACKING.EXPORT_FAILED' : 'CYCLE_TRACKING.SENSITIVE_EXPORT_FAILED');
            },
        });
}
