import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject } from '@angular/core';
import { Router } from '@angular/router';
import { FdUiDialogService } from 'fd-ui-kit';
import { firstValueFrom } from 'rxjs';

import { localizedPublicPath, type PublicSiteLocale, stripPublicLocale } from '../../../../config/public-site-paths';
import { AuthService } from '../../../../services/auth.service';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizationService } from '../../../../shared/i18n/localization.service';
import { ThemeService } from '../../../../shared/theme/theme.service';
import { type PublicHeaderLanguageSwitch, PublicSiteHeaderComponent } from '../../../public/contracts/public-site-header';

@Component({
    selector: 'fd-public-recipe-navigation',
    imports: [PublicSiteHeaderComponent],
    templateUrl: './public-navigation.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[style.display]': "auth.isAuthenticated() ? 'none' : 'block'" },
})
export class PublicRecipeNavigationComponent {
    private readonly theme = inject(ThemeService);
    private readonly localization = inject(LocalizationService);
    protected readonly auth = inject(AuthService);
    private readonly dialogService = inject(FdUiDialogService);
    private readonly router = inject(Router);
    private readonly destroyRef = inject(DestroyRef);

    private readonly language = injectCurrentLanguage();
    protected readonly languageSwitch = computed<PublicHeaderLanguageSwitch>(() => {
        const locale: PublicSiteLocale = this.language() === 'ru' ? 'ru' : 'en';
        const url = this.router.lastSuccessfulNavigation()?.finalUrl ?? this.router.parseUrl(this.router.url);
        if (stripPublicLocale(url.toString()) !== '/explore') {
            return { locale };
        }

        const target = locale === 'ru' ? 'en' : 'ru';
        const recipeLanguage: unknown = url.queryParams['language'];
        const alternate = this.router.createUrlTree([localizedPublicPath('/explore', target)], {
            queryParams: {
                ...url.queryParams,
                page: null,
                language: recipeLanguage === target || recipeLanguage === locale ? null : recipeLanguage,
            },
        });
        return { locale, links: locale === 'ru' ? { ru: url, en: alternate } : { en: url, ru: alternate } };
    });
    protected readonly appearance = computed(() => ({
        label: 'PUBLIC_RECIPES.THEME',
        icon: { ocean: 'water', leaf: 'eco', dark: 'dark_mode' }[this.theme.theme()],
    }));
    private appearanceDialogActive = false;

    protected async changeLanguageAsync(language: PublicSiteLocale): Promise<void> {
        if (language === this.language()) {
            return;
        }
        await this.localization.applyLanguagePreferenceAsync(language);
        await this.localization.loadTranslationsForRouteAsync(this.router.url);
    }

    protected async openAppearanceDialogAsync(): Promise<void> {
        if (this.appearanceDialogActive) {
            return;
        }

        this.appearanceDialogActive = true;
        try {
            const { AppearanceDialogComponent } = await import('../../../../components/shared/appearance-dialog/appearance-dialog');
            if (this.destroyRef.destroyed) {
                return;
            }

            const dialog = this.dialogService.open(AppearanceDialogComponent, {
                size: 'md',
                data: { theme: this.theme.theme(), uiStyle: this.theme.uiStyle(), persistence: 'local' },
            });
            const unregisterClose = this.destroyRef.onDestroy(() => {
                dialog.close();
            });
            await firstValueFrom(dialog.afterClosed());
            unregisterClose();
        } finally {
            this.appearanceDialogActive = false;
        }
    }
}
