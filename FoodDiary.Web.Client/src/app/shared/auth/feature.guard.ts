import { inject } from '@angular/core';
import { type CanMatchFn, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { AuthService } from '../../services/auth.service';
import { FeatureAccessService } from '../api/feature-access.service';

export function featureGuard(key: string): CanMatchFn {
    return async () => {
        const router = inject(Router);
        const access = inject(FeatureAccessService);
        await inject(AuthService).ensureSessionReadyAsync();
        return (await firstValueFrom(access.check(key))) || router.createUrlTree(['/']);
    };
}
