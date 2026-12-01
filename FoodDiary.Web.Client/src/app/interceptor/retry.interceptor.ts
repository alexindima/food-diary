import { HttpErrorResponse, type HttpInterceptorFn, HttpStatusCode } from '@angular/common/http';
import { inject } from '@angular/core';
import { retry, throwError, timer } from 'rxjs';

import { RETRY_TIMING_CONFIG } from '../config/runtime-ui.tokens';

export const retryInterceptor: HttpInterceptorFn = (req, next) => {
    if (req.method !== 'GET') {
        return next(req);
    }

    const timingConfig = inject(RETRY_TIMING_CONFIG);
    return next(req).pipe(
        retry({
            count: timingConfig.attemptCount,
            delay: (error, retryCount) => {
                if (
                    error instanceof HttpErrorResponse &&
                    error.status >= Number(HttpStatusCode.BadRequest) &&
                    error.status < Number(HttpStatusCode.InternalServerError)
                ) {
                    return throwError(() => error);
                }

                const delayMs = Math.pow(2, retryCount - 1) * timingConfig.baseDelayMs;
                return timer(delayMs);
            },
        }),
    );
};
