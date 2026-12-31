import { inject } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';

import { AuthService } from '../services/auth.service';
import { NavigationService } from '../services/navigation.service';
import { AuthRecoveryStateService } from '../shared/auth/auth-recovery-state.service';
import { LocalizationService } from '../shared/i18n/localization.service';

export const dietologistGuard: CanActivateFn = async (_route, state) => {
    const authService = inject(AuthService);
    const navigationService = inject(NavigationService);
    const localizationService = inject(LocalizationService);
    const router = inject(Router);
    const recovery = inject(AuthRecoveryStateService);
    await authService.ensureSessionReadyAsync();

    if (!authService.isAuthenticated()) {
        if (recovery.issue() !== null) {
            recovery.returnUrl = state.url;
            return false;
        }
        await navigationService.navigateToAuthAsync('login', state.url);
        return false;
    }

    if (authService.mustChangePassword()) {
        await navigationService.navigateToRequiredPasswordChangeAsync(state.url);
        return false;
    }

    if (authService.requiresEmailVerification()) {
        await navigationService.navigateToEmailVerificationPendingAsync({ returnUrl: state.url });
        return false;
    }

    if (!authService.isDietologist()) {
        return router.createUrlTree(['/']);
    }

    await localizationService.loadApplicationTranslationsAsync();
    return true;
};
