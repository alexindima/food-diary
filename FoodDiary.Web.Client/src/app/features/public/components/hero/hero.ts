import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiSegmentedToggleComponent, type FdUiSegmentedToggleOption } from 'fd-ui-kit/segmented-toggle/fd-ui-segmented-toggle';

import { localizedPublicPath, publicSiteLocale } from '../../../../config/public-site-paths';
import { PublicAuthNavigationService } from '../../lib/public-auth-navigation.service';

const referenceGrams = 100;
const kcalPerGram = { protein: 4, fat: 9, carbs: 4 };
const examples = {
    breakfast: { image: 'greek-yogurt', name: 'LANDING_HERO.SAMPLE.YOGURT', protein: 8, fat: 4, carbs: 18 },
    lunch: { image: 'salmon-bowl', name: 'LANDING_HERO.SAMPLE.BOWL', protein: 10, fat: 8, carbs: 14 },
    dinner: { image: 'chicken-avocado-salad', name: 'LANDING_HERO.SAMPLE.SALAD', protein: 12, fat: 8, carbs: 6 },
};
type Slot = keyof typeof examples;

@Component({
    selector: 'fd-hero',
    imports: [RouterLink, FdUiButtonComponent, FdUiSegmentedToggleComponent, NgOptimizedImage, TranslatePipe],
    templateUrl: './hero.html',
    styleUrl: './hero.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HeroComponent {
    private readonly auth = inject(PublicAuthNavigationService);
    protected readonly premium = localizedPublicPath('/pricing', publicSiteLocale(inject(Router).url));
    protected readonly catalog = localizedPublicPath('/explore', publicSiteLocale(inject(Router).url));
    protected readonly options: Array<FdUiSegmentedToggleOption<Slot>> = [
        { value: 'breakfast', labelKey: 'LANDING_HERO.SAMPLE.BREAKFAST' },
        { value: 'lunch', labelKey: 'LANDING_HERO.SAMPLE.LUNCH' },
        { value: 'dinner', labelKey: 'LANDING_HERO.SAMPLE.DINNER' },
    ];
    protected readonly minGrams = 50;
    protected readonly maxGrams = 600;
    protected readonly selected = signal<Slot>('lunch');
    private readonly portions = signal({ breakfast: 200, lunch: 300, dinner: 250 });
    protected readonly grams = computed(() => this.portions()[this.selected()]);
    protected readonly meal = computed(() => {
        const { image, name, protein, fat, carbs } = examples[this.selected()];
        const scale = this.grams() / referenceGrams;
        return {
            name,
            src: `assets/images/stubs/products/${image}-photo.webp`,
            calories: (kcalPerGram.protein * protein + kcalPerGram.carbs * carbs + kcalPerGram.fat * fat) * scale,
            protein: protein * scale,
            fat: fat * scale,
            carbs: carbs * scale,
        };
    });

    protected changePortion(delta: number): void {
        const grams = Math.max(this.minGrams, Math.min(this.maxGrams, this.grams() + delta));
        this.portions.update(portions => ({ ...portions, [this.selected()]: grams }));
    }

    protected async registerAsync(): Promise<void> {
        await this.auth.navigateAsync('register');
    }
}
