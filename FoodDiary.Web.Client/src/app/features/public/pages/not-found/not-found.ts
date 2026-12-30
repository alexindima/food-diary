import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, RESPONSE_INIT } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { HTTP_STATUS } from 'fd-api/http-status';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { localizedPublicPath, type PublicSiteLocale } from '../../../../config/public-site-paths';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';

const suggestions = [
    { path: '/explore', label: 'NOT_FOUND.CATALOG', photo: 'products/chicken-avocado-salad' },
    { path: '/meal-planner', label: 'NOT_FOUND.PLAN', photo: 'products/salmon-bowl' },
    { path: '/guides/calories-in-homemade-meals', label: 'NOT_FOUND.RECIPE', photo: 'meals/lunch-soup' },
    { path: '/guides/how-to-keep-a-food-diary', label: 'NOT_FOUND.DIARY_GUIDE', photo: 'products/greek-yogurt' },
];

@Component({
    selector: 'fd-not-found',
    imports: [RouterLink, TranslatePipe, NgOptimizedImage, FdUiIconComponent],
    templateUrl: './not-found.html',
    styleUrl: './not-found.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotFoundComponent {
    private readonly language = injectCurrentLanguage();
    private readonly locale = computed<PublicSiteLocale>(() => (this.language().startsWith('ru') ? 'ru' : 'en'));
    protected readonly homePath = computed(() => localizedPublicPath('/', this.locale()));
    protected readonly diaryPath = computed(() => localizedPublicPath('/food-diary', this.locale()));
    protected readonly suggestions = computed(() =>
        suggestions.map(({ path, label, photo }) => ({
            label,
            path: localizedPublicPath(path, this.locale()),
            image: `assets/images/stubs/${photo}-photo.webp`,
        })),
    );

    public constructor() {
        const response = inject(RESPONSE_INIT, { optional: true });
        if (response !== null) {
            response.status = HTTP_STATUS.NotFound;
        }
    }
}
