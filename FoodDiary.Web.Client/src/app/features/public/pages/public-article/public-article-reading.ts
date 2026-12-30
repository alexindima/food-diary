import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { environment } from '../../../../../environments/environment';
import { localizedPublicPath, publicSiteLocale } from '../../../../config/public-site-paths';
import type { PublicArticleKey } from './public-article.config';

@Component({
    selector: 'fd-public-article-reading',
    imports: [RouterLink, TranslatePipe, FdUiIconComponent],
    templateUrl: './public-article-reading.html',
    styleUrl: './public-article-reading.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicArticleReadingComponent {
    private readonly locale = publicSiteLocale(inject(Router).url);
    public readonly publicPageKey = input.required<PublicArticleKey>();
    protected readonly catalog = localizedPublicPath('/explore', this.locale);
    protected readonly calculator = localizedPublicPath('/guides/calories-in-homemade-meals', this.locale);
    protected readonly privacy = localizedPublicPath('/privacy-policy', this.locale);
    protected readonly terms = localizedPublicPath('/terms-of-service', this.locale);
    protected readonly supportEmail = environment.supportEmail;
    protected readonly sections = computed(() => {
        const baseKey = this.publicPageKey();
        return ['FIRST', 'SECOND', 'THIRD', 'FOURTH'].map(key => `${baseKey}.SECTIONS.${key}`);
    });
}
