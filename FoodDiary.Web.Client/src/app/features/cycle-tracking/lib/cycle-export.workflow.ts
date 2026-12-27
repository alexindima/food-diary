import { HttpStatusCode } from '@angular/common/http';
import { catchError, from, map, type Observable, of } from 'rxjs';

import type { ExportService } from '../../../shared/api/export.service';
import { getNumberProperty, getRecordProperty, getStringProperty } from '../../../shared/lib/unknown-value.utils';
import type { CycleExportRange } from './cycle-export-range';

export type CycleExportDialogData = CycleExportRange & { sensitive: boolean; today: string; canExport: () => boolean };
export type CycleExportSelection = CycleExportRange & { currentPassword?: string };

export function cycleExportDates({ dateFrom, dateTo }: CycleExportRange): CycleExportRange & { timeZoneOffsetMinutes: number } {
    return { dateFrom, dateTo, timeZoneOffsetMinutes: -new Date().getTimezoneOffset() };
}

export function requestCycleExport(
    service: Pick<ExportService, 'exportCycle' | 'exportSensitiveCycle'>,
    selection: CycleExportRange,
    currentPassword?: string,
): Observable<void> {
    const range = cycleExportDates(selection);
    return currentPassword === undefined ? service.exportCycle(range) : service.exportSensitiveCycle({ ...range, currentPassword });
}

export function cycleExportCodeError(error: unknown, sending: boolean): Observable<string> {
    const body = getRecordProperty(error, 'error');
    // The CSV endpoint also delivers error responses as blobs.
    const payload =
        body instanceof Blob
            ? from(body.text()).pipe(
                  map((text): unknown => JSON.parse(text)),
                  catchError(() => of(null)),
              )
            : of(body);
    return payload.pipe(
        map(value => {
            const code = getStringProperty(value, 'error') ?? getStringProperty(value, 'code') ?? value ?? error;
            return exportFailureKey(code, getNumberProperty(error, 'status'), sending);
        }),
    );
}

function exportFailureKey(code: unknown, status: number | undefined, sending: boolean): string {
    if (code === 'CycleExport.InvalidCode') {
        return 'CYCLE_TRACKING.EXPORT_CODE_INVALID';
    }
    if (sending && code === 'CycleExport.RateLimited') {
        return 'CYCLE_TRACKING.EXPORT_CODE_SEND_LIMIT';
    }
    if (status === HttpStatusCode.TooManyRequests) {
        return 'CYCLE_TRACKING.EXPORT_CODE_LIMIT';
    }
    if (code === 'CycleExport.Unavailable') {
        return 'CYCLE_TRACKING.EXPORT_CODE_UNAVAILABLE';
    }
    if (status === HttpStatusCode.Forbidden || status === HttpStatusCode.NotFound) {
        return 'CYCLE_TRACKING.EXPORT_CODE_DENIED';
    }
    return sending ? 'CYCLE_TRACKING.EXPORT_CODE_SEND_FAILED' : 'CYCLE_TRACKING.EXPORT_FAILED';
}
