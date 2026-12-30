import { type DestroyRef, inject, Injector, Service } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { localizedPublicPath, publicSiteLocale, stripPublicLocale } from '../../../config/public-site-paths';
import { PublicAuthDialogService, type PublicAuthMode } from './public-auth-dialog.service';

const destinations: Readonly<Partial<Record<string, string>>> = {
    '/meal-planner': '/meal-plans',
    '/meal-prep-planner': '/meal-plans',
    '/nutrition-planner': '/meal-plans',
    '/shopping-list-for-meal-planning': '/shopping-lists',
    '/weight-tracker': '/weight-history',
    '/body-progress-tracker': '/waist-history',
    '/weight-loss-app': '/weekly-check-in',
    '/intermittent-fasting': '/fasting',
    '/nutrition-tracker': '/statistics',
    '/dietologist-collaboration': '/profile',
    '/guides/calories-in-homemade-meals': '/recipes',
    '/pricing': '/premium',
    '/about': '/dashboard',
    '/privacy-policy': '/profile',
    '/terms-of-service': '/dashboard',
    '/refund-policy': '/premium',
};

@Service()
export class PublicAuthNavigationService {
    private readonly router = inject(Router);
    private readonly injector = inject(Injector);
    private opening = false;

    public async navigateAsync(mode: PublicAuthMode, destroyRef?: DestroyRef): Promise<boolean> {
        const source = this.router.url;
        const path = stripPublicLocale(source);
        if (path === '/') {
            return this.router.navigate([localizedPublicPath('/', publicSiteLocale(source))], {
                queryParams: { auth: mode },
                queryParamsHandling: 'merge',
                preserveFragment: true,
                replaceUrl: true,
            });
        }
        if (this.opening) {
            return false;
        }
        this.opening = true;
        try {
            const dialog = await this.injector.get(PublicAuthDialogService).openAsync({
                mode,
                returnUrl: path === '/explore' || path.startsWith('/explore/') ? source : (destinations[path] ?? '/meals'),
                destroyRef,
                canOpen: () => this.router.url === source,
            });
            if (dialog === null) {
                return false;
            }
            await firstValueFrom(dialog.afterClosed(), { defaultValue: null });
            return true;
        } finally {
            this.opening = false;
        }
    }
}
