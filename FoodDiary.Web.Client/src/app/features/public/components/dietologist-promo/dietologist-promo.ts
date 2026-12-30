import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { localizedPublicPath, publicSiteLocale } from '../../../../config/public-site-paths';

@Component({
    selector: 'fd-dietologist-promo',
    imports: [TranslatePipe, FdUiIconComponent, RouterLink],
    templateUrl: './dietologist-promo.html',
    styleUrl: './dietologist-promo.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DietologistPromoComponent {
    private readonly router = inject(Router);
    protected readonly sharingPath = computed(() => {
        this.router.lastSuccessfulNavigation();
        return localizedPublicPath('/dietologist-collaboration', publicSiteLocale(this.router.url));
    });
}
