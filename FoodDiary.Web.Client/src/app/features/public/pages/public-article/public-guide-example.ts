import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { localizedPublicPath, publicSiteLocale } from '../../../../config/public-site-paths';

const labelGrams = 100;
const ingredients = {
    'PUBLIC_PAGES.DIARY_GUIDE': [
        { key: 'YOGURT', grams: 200, per100: 140 },
        { key: 'GRANOLA', grams: 25, per100: 424 },
        { key: 'BERRIES', grams: 80, per100: 50 },
    ],
    'PUBLIC_PAGES.RECIPE_GUIDE': [
        { key: 'RICE', grams: 150, per100: 360 },
        { key: 'CHICKEN', grams: 200, per100: 115 },
        { key: 'ONION', grams: 100, per100: 40 },
        { key: 'OIL', grams: 10, per100: 900 },
    ],
};

@Component({
    selector: 'fd-public-guide-example',
    imports: [RouterLink, TranslatePipe, FdUiIconComponent],
    templateUrl: './public-guide-example.html',
    styleUrl: './public-guide-example.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicGuideExampleComponent {
    private readonly locale = publicSiteLocale(inject(Router).url);
    public readonly guideKey = input.required<keyof typeof ingredients>();
    protected readonly rows = computed(() =>
        ingredients[this.guideKey()].map(row => ({ ...row, calories: (row.grams * row.per100) / labelGrams })),
    );
    protected readonly total = computed(() => this.rows().reduce((sum, row) => sum + row.calories, 0));
    protected readonly checks = ['FIRST', 'SECOND', 'THIRD'];
    protected readonly related = computed(() =>
        localizedPublicPath(this.guideKey() === 'PUBLIC_PAGES.RECIPE_GUIDE' ? '/explore' : '/food-log', this.locale),
    );
}
