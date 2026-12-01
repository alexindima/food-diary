import type { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { finalize } from 'rxjs';

import { FORCE_GLOBAL_LOADING, SKIP_GLOBAL_LOADING } from '../constants/global-loading-context.tokens';
import { GlobalLoadingService } from '../services/global-loading.service';

export const globalLoadingInterceptor: HttpInterceptorFn = (req, next) => {
    if (req.context.get(SKIP_GLOBAL_LOADING) || (req.method !== 'GET' && !req.context.get(FORCE_GLOBAL_LOADING))) {
        return next(req);
    }

    const complete = inject(GlobalLoadingService).trackRequest();
    return next(req).pipe(finalize(complete));
};
