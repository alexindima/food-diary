import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { publicSiteLocale } from '../../../../../config/public-site-paths';

type ProductScreen = { name: string; width: number; height: number };

const screens: Readonly<Partial<Record<string, ProductScreen>>> = {
    NUTRITION_DIARY_PAGE: { name: 'diary', width: 1038, height: 654 },
    MEAL_PLANNER_PAGE: { name: 'plan', width: 1088, height: 720 },
    MEAL_PREP_PLANNER_PAGE: { name: 'yield', width: 840, height: 436 },
    NUTRITION_TRACKER_PAGE: { name: 'week', width: 1106, height: 1168 },
};

@Component({
    selector: 'fd-product-screen',
    imports: [NgOptimizedImage, TranslatePipe],
    templateUrl: './product-screen.html',
    styleUrl: './product-screen.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductScreenComponent {
    private readonly locale = publicSiteLocale(inject(Router).url);
    public readonly topic = input.required<string>();
    protected readonly screen = computed(() => {
        const screen = screens[this.topic()];
        if (screen === undefined) {
            return null;
        }
        return {
            ...screen,
            key: `SEO_PAGE.SCREENS.${screen.name.toUpperCase()}`,
            src: `assets/images/public/${screen.name}-${this.locale}.webp`,
        };
    });
}
