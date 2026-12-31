import { inject } from '@angular/core';
import type { CanActivateFn } from '@angular/router';

import { AuthService } from '../../../services/auth.service';
import { NavigationService } from '../../../services/navigation.service';
import { authReturnUrl } from '../../../shared/auth/auth-return-url';

export const requiredPasswordChangeGuard: CanActivateFn = async route => {
    const authService = inject(AuthService);
    const navigationService = inject(NavigationService);
    await authService.ensureSessionReadyAsync();

    const destinations = route.queryParamMap.getAll('returnUrl');
    const returnUrl = destinations.length === 1 ? authReturnUrl(destinations[0]) : null;
    if (!authService.isAuthenticated()) {
        await navigationService.navigateToAuthAsync('login', returnUrl ?? undefined);
        return false;
    }

    if (!authService.mustChangePassword()) {
        await navigationService.navigateToReturnUrlAsync(returnUrl);
        return false;
    }

    return true;
};
