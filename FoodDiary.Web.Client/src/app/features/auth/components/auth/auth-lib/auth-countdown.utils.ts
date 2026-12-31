import type { DestroyRef, WritableSignal } from '@angular/core';

import { MS_PER_SECOND } from '../../../../../shared/lib/time.constants';
import type { BrowserWindowService } from '../../../../../shared/platform/browser-window.service';

type CountdownTimer = Pick<BrowserWindowService, 'setInterval' | 'clearInterval'>;

export function refreshOnResume(browserDocument: Document | undefined, refresh: () => void): () => void {
    browserDocument?.addEventListener('visibilitychange', refresh);
    browserDocument?.defaultView?.addEventListener('pageshow', refresh);
    return () => {
        browserDocument?.removeEventListener('visibilitychange', refresh);
        browserDocument?.defaultView?.removeEventListener('pageshow', refresh);
    };
}

export function startSecondsCountdown(
    target: WritableSignal<number>,
    seconds: number,
    destroyRef: DestroyRef,
    clock: CountdownTimer | { timer: CountdownTimer; document: Document },
): () => void {
    const { timer, document: browserDocument } = 'timer' in clock ? clock : { timer: clock, document: undefined };
    const deadline = Date.now() + seconds * MS_PER_SECOND;
    target.set(seconds);
    // A sleeping tab can skip any number of ticks. Reconcile on resume, before the next interval.
    const refresh = (): void => {
        const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / MS_PER_SECOND));
        target.set(remaining);
        if (remaining === 0) {
            stop();
        }
    };
    let intervalId = timer.setInterval(refresh, MS_PER_SECOND);
    const unsubscribe = refreshOnResume(browserDocument, refresh);
    const stop = (): void => {
        if (intervalId !== null) {
            timer.clearInterval(intervalId);
            intervalId = null;
        }
        unsubscribe();
    };
    destroyRef.onDestroy(stop);
    return stop;
}
