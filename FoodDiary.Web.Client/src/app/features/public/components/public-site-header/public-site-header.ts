import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, output, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, type UrlTree } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiDialogService, FdUiInlineAlertComponent } from 'fd-ui-kit';

import { localizedPublicPath, publicNavigationLinks, type PublicSiteLocale, publicSiteLocale } from '../../../../config/public-site-paths';
import { PwaInstallService } from '../../../../shared/service-worker/pwa-install.service';
import { PwaInstallPromotionService } from '../../../../shared/service-worker/pwa-install-promotion.service';
import { PublicAuthDirective } from '../../lib/public-auth.directive';
import { PublicLocaleChange } from '../../lib/public-locale-change';
import { type PublicHeaderAppearance, PublicHeaderMenuComponent } from './public-header-menu';

// Some pages share a single URL across languages. Switch those in place instead of linking to a nonexistent route.
export type PublicHeaderLanguageSwitch = { locale: PublicSiteLocale; links?: Record<PublicSiteLocale, UrlTree> };

@Component({
    selector: 'fd-public-site-header',
    imports: [
        PublicAuthDirective,
        RouterLink,
        RouterLinkActive,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiInlineAlertComponent,
        PublicHeaderMenuComponent,
    ],
    templateUrl: './public-site-header.html',
    styleUrl: './public-site-header.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicSiteHeaderComponent {
    private readonly destroyRef = inject(DestroyRef);
    private readonly dialogs = inject(FdUiDialogService);
    private readonly promotion = inject(PwaInstallPromotionService);
    protected readonly pwa = inject(PwaInstallService);

    private readonly loadingInstructions = signal(false);
    protected readonly installBusy = computed(() => this.pwa.isInstalling() || this.loadingInstructions());
    protected readonly manualInstallPlatform = computed(() => {
        const mode = this.pwa.installMode();
        if (mode === 'ios') {
            return 'ios';
        }
        return mode === null && !this.pwa.isInstalling() && this.pwa.canShowAndroidInstallInstructions() ? 'android' : null;
    });
    protected readonly showInstallAction = computed(
        () => this.pwa.installMode() !== null || this.manualInstallPlatform() !== null || this.pwa.isInstalling(),
    );
    public readonly path = input('/');
    public readonly languageSwitch = input<PublicHeaderLanguageSwitch>();
    public readonly languageChange = output<PublicSiteLocale>();
    public readonly appearance = input<PublicHeaderAppearance>();
    public readonly appearanceRequested = output();
    protected readonly locale = computed(() => this.languageSwitch()?.locale ?? publicSiteLocale(this.path()));
    protected readonly home = computed(() => localizedPublicPath('/', this.locale()));
    protected readonly links = computed(() => publicNavigationLinks(this.locale()));
    protected readonly languages = computed(() => {
        const languageSwitch = this.languageSwitch();
        return (['en', 'ru'] as const).map(lang => ({
            lang,
            label: lang.toUpperCase(),
            path: languageSwitch === undefined ? localizedPublicPath(this.path(), lang) : languageSwitch.links?.[lang],
            change: new PublicLocaleChange(),
        }));
    });

    protected async installAsync(trigger: FdUiButtonComponent): Promise<void> {
        if (this.installBusy()) {
            return;
        }

        const platform = this.manualInstallPlatform();
        if (platform === null) {
            await this.promotion.installAsync();
            return;
        }

        const restoreFocus = trigger.nativeControl();
        this.loadingInstructions.set(true);
        try {
            const { PublicInstallInstructionsComponent } = await import('./public-install-instructions');
            if (!this.destroyRef.destroyed && this.manualInstallPlatform() === platform) {
                this.dialogs.open(PublicInstallInstructionsComponent, { size: 'sm', data: platform, restoreFocus });
            }
        } finally {
            this.loadingInstructions.set(false);
        }
    }
}
