import { UpperCasePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import {
    FdUiButtonComponent,
    FdUiDialogService,
    FdUiIconComponent,
    FdUiMenuComponent,
    FdUiMenuItemComponent,
    FdUiMenuTriggerDirective,
} from 'fd-ui-kit';
import { firstValueFrom } from 'rxjs';

import { localizedPublicPath, publicNavigationLinks, stripPublicLocale } from '../../../../config/public-site-paths';
import { AuthService } from '../../../../services/auth.service';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizationService } from '../../../../shared/i18n/localization.service';
import { ThemeService } from '../../../../shared/theme/theme.service';
import { PublicAuthDialogService } from '../../../public/contracts/auth-dialog';

@Component({
    selector: 'fd-public-recipe-navigation',
    imports: [
        RouterLink,
        RouterLinkActive,
        TranslatePipe,
        UpperCasePipe,
        FdUiButtonComponent,
        FdUiIconComponent,
        FdUiMenuComponent,
        FdUiMenuItemComponent,
        FdUiMenuTriggerDirective,
    ],
    templateUrl: './public-navigation.html',
    styleUrl: './public-navigation.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[style.display]': "auth.isAuthenticated() ? 'none' : 'block'" },
})
export class PublicRecipeNavigationComponent {
    protected readonly theme = inject(ThemeService);
    private readonly localization = inject(LocalizationService);
    protected readonly auth = inject(AuthService);
    private readonly dialog = inject(PublicAuthDialogService);
    private readonly dialogService = inject(FdUiDialogService);
    private readonly router = inject(Router);
    private readonly destroyRef = inject(DestroyRef);

    protected readonly language = injectCurrentLanguage();
    private readonly locale = computed(() => (this.language() === 'ru' ? 'ru' : 'en'));
    protected readonly homePath = computed(() => localizedPublicPath('/', this.locale()));
    protected readonly links = computed(() => publicNavigationLinks(this.locale()));
    protected readonly themeIcon = computed(() => ({ ocean: 'water', leaf: 'eco', dark: 'dark_mode' })[this.theme.theme()]);
    private appearanceDialogActive = false;

    protected async changeLanguageAsync(language: string): Promise<void> {
        if (stripPublicLocale(this.router.url) === '/explore') {
            if (language !== this.locale()) {
                const url = this.router.parseUrl(this.router.url);
                const recipeLanguage: unknown = url.queryParams['language'];
                await this.router.navigate([localizedPublicPath('/explore', language === 'ru' ? 'ru' : 'en')], {
                    queryParams: {
                        ...url.queryParams,
                        page: null,
                        language: recipeLanguage === language || recipeLanguage === this.locale() ? null : recipeLanguage,
                    },
                });
            }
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

    protected login(): void {
        void this.dialog.openAsync({ mode: 'login', returnUrl: this.router.url, destroyRef: this.destroyRef });
    }
}
