import { formatDate } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

import { AuthService } from '../../../services/auth.service';
import { resolveAppLocale } from '../../../shared/lib/locale.constants';
import { isIncludedMealAiItem } from '../../../shared/lib/meal-ai-item.utils';
import { normalizeQualityScore } from '../../../shared/lib/quality-score.utils';
import { EntityCardComponent } from '../entity-card/entity-card';
import type { MealCardItem } from './meal-card.types';
import { createMealPhotos } from './meal-photos';

export type { MealCardItem } from './meal-card.types';

@Component({
    selector: 'fd-meal-card',
    imports: [TranslatePipe, EntityCardComponent],
    templateUrl: './meal-card.html',
    styleUrl: './meal-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealCardComponent {
    private readonly translateService = inject(TranslateService);
    private readonly authService = inject(AuthService);

    public readonly meal = input.required<MealCardItem>();
    public readonly favoriteLoading = input(false);
    public readonly showDate = input(false);
    public readonly showAction = input(false);
    public readonly actionIcon = input('replay');
    public readonly actionAriaLabel = input<string | null>(null);
    public readonly open = output();
    public readonly favoriteToggle = output();
    public readonly action = output();
    protected readonly isFavorite = computed(() => Boolean(this.meal().isFavorite));
    protected readonly isAuthenticated = this.authService.isAuthenticated;
    protected readonly canToggleFavorite = computed(() => this.isAuthenticated() && this.meal().id.length > 0);
    protected readonly favoriteAriaLabelKey = computed(() =>
        this.isFavorite() ? 'MEAL_DETAIL.REMOVE_FAVORITE' : 'MEAL_DETAIL.ADD_FAVORITE',
    );
    protected readonly nutrition = computed(() => ({
        proteins: this.meal().totalProteins,
        fats: this.meal().totalFats,
        carbs: this.meal().totalCarbs,
        fiber: this.meal().totalFiber,
        alcohol: this.meal().totalAlcohol,
    }));
    protected readonly quality = computed(() => {
        const score = this.qualityScore();
        const grade = this.meal().qualityGrade;
        return score === null || grade === null || grade === undefined ? null : { score, grade };
    });
    protected readonly qualityScore = computed(() => {
        const score = this.meal().qualityScore;
        if (score === null || score === undefined) {
            return null;
        }

        return normalizeQualityScore(score);
    });
    private readonly recognizedItems = computed(
        () => this.meal().aiSessions?.flatMap(session => session?.items?.filter(isIncludedMealAiItem) ?? []) ?? [],
    );
    protected readonly itemCount = computed(() => (this.meal().items?.length ?? 0) + this.recognizedItems().length);
    protected readonly description = computed(() => {
        const names =
            this.meal().items?.flatMap(item => {
                const name = item?.product?.name?.trim() ?? item?.recipe?.name?.trim();
                return name !== undefined && name.length > 0 ? [name] : [];
            }) ?? [];
        const recognizedNames = this.recognizedItems().flatMap(item => {
            const name = item.nameLocal?.trim() ?? item.nameEn?.trim();
            return name !== undefined && name.length > 0 ? [name.charAt(0).toLocaleUpperCase() + name.slice(1)] : [];
        });
        names.push(...recognizedNames);
        return names.length > 0 ? names.join(', ') : `${this.translateService.instant('MEAL_CARD.ITEM_COUNT')}: ${this.itemCount()}`;
    });
    protected readonly mealTime = computed(() => {
        const format = this.showDate() ? 'd MMM, HH:mm' : 'HH:mm';
        return formatDate(this.meal().date, format, resolveAppLocale(this.translateService.getCurrentLang()));
    });
    protected readonly mealTitle = computed(() => {
        const mealType = this.meal().mealType?.trim();
        const normalizedMealType = mealType !== undefined && mealType.length > 0 ? mealType.toUpperCase() : 'OTHER';
        return this.translateService.instant(`MEAL_CARD.MEAL_TYPES.${normalizedMealType}`);
    });
    private readonly photos = createMealPhotos(this.meal, this.mealTitle);
    protected readonly coverImage = this.photos.coverImage;
    protected readonly collageImages = this.photos.collageImages;
    protected readonly hasPreviewImage = this.photos.hasPreviewImage;
    protected readonly previewImageCount = this.photos.previewImageCount;

    protected openCard(): void {
        this.open.emit();
    }

    protected previewCardImage(): void {
        this.photos.open();
    }

    protected toggleFavorite(): void {
        if (this.favoriteLoading()) {
            return;
        }

        this.favoriteToggle.emit();
    }

    protected emitAction(): void {
        this.action.emit();
    }
}
