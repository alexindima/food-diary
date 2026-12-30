import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, signal } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import {
    FdUiButtonComponent,
    FdUiDialogService,
    FdUiInlineAlertComponent,
    FdUiMenuComponent,
    FdUiMenuItemComponent,
    FdUiMenuTriggerDirective,
} from 'fd-ui-kit';

import { localizedPublicPath, publicNavigationLinks, publicSiteLocale } from '../../../../config/public-site-paths';
import { PwaInstallService } from '../../../../shared/service-worker/pwa-install.service';
import { PwaInstallPromotionService } from '../../../../shared/service-worker/pwa-install-promotion.service';
import { PublicAuthDirective } from '../../lib/public-auth.directive';
import { PublicLocaleChange } from '../../lib/public-locale-change';

@Component({
    selector: 'fd-public-site-header',
    imports: [
        PublicAuthDirective,
        RouterLink,
        RouterLinkActive,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiInlineAlertComponent,
        FdUiMenuComponent,
        FdUiMenuItemComponent,
        FdUiMenuTriggerDirective,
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
    protected readonly locale = computed(() => publicSiteLocale(this.path()));
    protected readonly home = computed(() => localizedPublicPath('/', this.locale()));
    protected readonly links = computed(() => publicNavigationLinks(this.locale()));
    protected readonly languages = computed(() => [
        { label: 'EN', lang: 'en', path: localizedPublicPath(this.path(), 'en'), change: new PublicLocaleChange() },
        { label: 'RU', lang: 'ru', path: localizedPublicPath(this.path(), 'ru'), change: new PublicLocaleChange() },
    ]);

    protected async installAsync(trigger: FdUiButtonComponent): Promise<void> {
        if (this.loadingInstructions()) {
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
