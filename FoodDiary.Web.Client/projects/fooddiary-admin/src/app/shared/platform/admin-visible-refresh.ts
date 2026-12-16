import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { inject, PLATFORM_ID } from '@angular/core';
import { defer, distinctUntilChanged, EMPTY, fromEvent, map, type Observable, startWith, switchMap, timer } from 'rxjs';

const REFRESH_INTERVAL_MS = 10_000;

export function adminVisibleRefresh(intervalMs = REFRESH_INTERVAL_MS): Observable<number> {
    const browserDocument = inject(DOCUMENT);
    if (!isPlatformBrowser(inject(PLATFORM_ID))) {
        return EMPTY;
    }

    return defer(() =>
        fromEvent(browserDocument, 'visibilitychange').pipe(
            map(() => !browserDocument.hidden),
            startWith(!browserDocument.hidden),
            distinctUntilChanged(),
            switchMap((visible, index) => (visible ? timer(index === 0 ? intervalMs : 0, intervalMs) : EMPTY)),
        ),
    );
}
