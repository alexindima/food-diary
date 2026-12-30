import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiSegmentedToggleComponent } from 'fd-ui-kit/segmented-toggle/fd-ui-segmented-toggle';

import { localizedPublicPath, publicSiteLocale } from '../../../../config/public-site-paths';
import type { PublicArticleKey, PublicArticlePreview } from './public-article.config';
import { RecognitionExampleComponent } from './recognition-example';

@Component({
    selector: 'fd-public-article-preview',
    imports: [RecognitionExampleComponent, NgOptimizedImage, RouterLink, FdUiIconComponent, FdUiSegmentedToggleComponent, TranslatePipe],
    templateUrl: './public-article-preview.html',
    styleUrl: './public-article-preview.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicArticlePreviewComponent {
    private readonly locale = publicSiteLocale(inject(Router).url);
    public readonly baseKey = input.required<PublicArticleKey>();
    public readonly preview = input.required<PublicArticlePreview>();
    public readonly prices = input.required<{ monthly: string; yearly: string }>();

    protected readonly prefix = computed(() => `${this.baseKey()}.PREVIEW`);
    protected readonly selected = signal('FIRST');
    protected readonly selection = computed(() => `${this.prefix()}.${this.selected()}`);
    protected readonly options = computed(() =>
        ['FIRST', 'SECOND', 'THIRD'].map(value => ({ value, labelKey: `${this.prefix()}.${value}.LABEL` })),
    );
    protected readonly links = computed(() => {
        const preview = this.preview();
        return preview.kind === 'directory'
            ? preview.links.map(link => ({
                  ...link,
                  path: localizedPublicPath(link.path, this.locale),
                  title: `${this.prefix()}.${link.key}.TITLE`,
                  text: `${this.prefix()}.${link.key}.TEXT`,
              }))
            : [];
    });
}
