import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { localizedPublicPath, publicSiteLocale } from '../../../../config/public-site-paths';

export type LandingFaqItem = {
    questionKey: string;
    answerKey: string;
};

export type LandingFaqGuide = {
    titleKey: string;
    links: ReadonlyArray<{ path: string; labelKey: string }>;
};

@Component({
    selector: 'fd-landing-faq',
    imports: [RouterLink, TranslatePipe],
    templateUrl: './landing-faq.html',
    styleUrl: './landing-faq.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LandingFaqComponent {
    private readonly router = inject(Router);

    public readonly questions = input.required<readonly LandingFaqItem[]>();
    public readonly guides = input.required<readonly LandingFaqGuide[]>();
    protected readonly localizedGuides = computed(() => {
        this.router.lastSuccessfulNavigation();
        const locale = publicSiteLocale(this.router.url);
        return this.guides().map(group => ({
            titleKey: group.titleKey,
            links: group.links.map(link => ({ labelKey: link.labelKey, path: localizedPublicPath(link.path, locale) })),
        }));
    });
}
