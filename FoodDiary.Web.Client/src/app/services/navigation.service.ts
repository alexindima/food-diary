import { inject, Service } from '@angular/core';
import { Router } from '@angular/router';

import { localizedPublicPath } from '../config/public-site-paths';
import type { AuthMode } from '../shared/auth/auth.data';
import { LocalizationService } from '../shared/i18n/localization.service';
import { formatDateInputValue } from '../shared/lib/local-date.utils';

@Service()
export class NavigationService {
    private readonly router = inject(Router);
    private readonly localizationService = inject(LocalizationService);

    public async navigateToHomeAsync(): Promise<void> {
        await this.router.navigate(['/dashboard']);
    }

    public async navigateToLandingAsync(): Promise<void> {
        await this.router.navigate([this.publicLandingPath()]);
    }

    public async navigateToAuthAsync(mode: AuthMode, returnUrl?: string, preview?: 'facebook'): Promise<void> {
        const queryParams = {
            auth: mode,
            ...(returnUrl !== undefined && returnUrl.length > 0 ? { returnUrl } : {}),
            ...(preview === 'facebook' ? { preview } : {}),
        };
        await this.router.navigate([this.publicLandingPath()], { queryParams });
    }

    public async navigateToEmailVerificationPendingAsync(options?: { autoResend?: boolean }): Promise<void> {
        const queryParams = options?.autoResend === true ? { autoResend: 'true' } : {};
        await this.router.navigate(['/verify-pending'], { queryParams });
    }

    public async navigateToRequiredPasswordChangeAsync(): Promise<void> {
        await this.router.navigate(['/change-password-required']);
    }

    public async navigateToReturnUrlAsync(returnUrl: string | null): Promise<void> {
        await this.router.navigateByUrl(returnUrl ?? '/dashboard');
    }

    public async navigateToProductListAsync(): Promise<void> {
        await this.router.navigate(['/products']);
    }

    public async navigateToProductAddAsync(extras?: { state?: Record<string, unknown> }): Promise<void> {
        await this.router.navigate(['/products/add'], extras);
    }

    public async navigateToProductEditAsync(id: string): Promise<void> {
        await this.router.navigate([`/products/${id}/edit`]);
    }

    public async navigateToMealListAsync(day?: Date): Promise<void> {
        if (day === undefined) {
            await this.router.navigate(['/meals']);
            return;
        }

        const date = formatDateInputValue(day);
        await this.router.navigate(['/meals'], { queryParams: { dateFrom: date, dateTo: date } });
    }

    public async navigateToMealAddAsync(
        mealType?: string,
        extras?: { state?: Record<string, unknown>; manual?: boolean },
    ): Promise<boolean> {
        const navigationExtras =
            mealType !== undefined && mealType.length > 0
                ? {
                      state: { mealType, ...extras?.state },
                      queryParams: extras?.manual === true ? { mealType, manual: 1 } : { mealType },
                  }
                : extras?.manual === true
                  ? { state: extras.state, queryParams: { manual: 1 } }
                  : { state: extras?.state };
        return this.router.navigate(['/meals/add'], navigationExtras);
    }

    public async navigateToMealEditAsync(id: string): Promise<void> {
        await this.router.navigate([`/meals/${id}/edit`]);
    }

    public async navigateToRecipeListAsync(): Promise<void> {
        await this.router.navigate(['/recipes']);
    }

    public async navigateToRecipeAddAsync(): Promise<void> {
        await this.router.navigate(['/recipes/add']);
    }

    public async navigateToRecipeEditAsync(id: string): Promise<void> {
        await this.router.navigate([`/recipes/${id}/edit`]);
    }

    public async navigateToFastingAsync(): Promise<void> {
        await this.router.navigate(['/fasting']);
    }

    public async navigateToProfileAsync(options?: { googleLink?: 'success' | 'failed' }): Promise<void> {
        if (options?.googleLink === undefined) {
            await this.router.navigate(['/profile']);
            return;
        }

        await this.router.navigate(['/profile'], {
            queryParams: { googleLink: options.googleLink },
        });
    }

    public async navigateToDietologistAsync(): Promise<void> {
        await this.router.navigate(['/dietologist']);
    }

    public async navigateToPremiumAccessAsync(): Promise<void> {
        await this.router.navigate(['/premium']);
    }

    public async navigateToWeightHistoryAsync(): Promise<void> {
        await this.router.navigate(['/weight-history']);
    }

    public async navigateToGoalsAsync(): Promise<void> {
        await this.router.navigate(['/goals']);
    }

    public async navigateToCycleTrackingAsync(): Promise<void> {
        await this.router.navigate(['/cycle-tracking']);
    }

    private publicLandingPath(): string {
        return localizedPublicPath('/', this.localizationService.getCurrentLanguage() === 'ru' ? 'ru' : 'en');
    }
}
