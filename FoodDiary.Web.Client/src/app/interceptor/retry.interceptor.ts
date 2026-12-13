import { HttpErrorResponse, type HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { HTTP_STATUS } from 'fd-api/http-status';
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
                    error.status >= HTTP_STATUS.BadRequest &&
                    error.status < HTTP_STATUS.InternalServerError
                ) {
                    return throwError(() => error);
                }

                const delayMs = Math.pow(2, retryCount - 1) * timingConfig.baseDelayMs;
                return timer(delayMs);
            },
        }),
    );
};
