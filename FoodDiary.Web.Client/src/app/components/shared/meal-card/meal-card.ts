import { formatDate, NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiHintDirective } from 'fd-ui-kit';

import { AuthService } from '../../../services/auth.service';
import { injectCurrentLanguage } from '../../../shared/i18n/inject-current-language';
import { getLocalizedNumberFormatter } from '../../../shared/i18n/localized-number-formatter';
import { resolveAppLocale } from '../../../shared/lib/locale.constants';
import { isIncludedMealAiItem } from '../../../shared/lib/meal-ai-item.utils';
import { diaryMealPlate } from '../../../shared/lib/meal-image.util';
import { normalizeQualityScore } from '../../../shared/lib/quality-score.utils';
import { EntityCardComponent } from '../entity-card/entity-card';
import type { MealCardItem } from './meal-card.types';
import { createMealPhotos } from './meal-photos';
import { MealThumbnailComponent } from './meal-thumbnail/meal-thumbnail';

export type { MealCardItem } from './meal-card.types';

@Component({
    selector: 'fd-meal-card',
    imports: [TranslatePipe, EntityCardComponent, FdUiButtonComponent, FdUiHintDirective, MealThumbnailComponent, NgOptimizedImage],
    templateUrl: './meal-card.html',
    styleUrl: './meal-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[class.diary-card]': 'diary()' },
})
export class MealCardComponent {
    private readonly translateService = inject(TranslateService);
    private readonly authService = inject(AuthService);
    private readonly language = injectCurrentLanguage();

    public readonly meal = input.required<MealCardItem>();
    public readonly diary = input(false);
    public readonly history = input(false);
    public readonly timeZoneId = input<string | null>();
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
    protected readonly diaryNutrition = computed(() => {
        const meal = this.meal();
        const unknown = new Set(meal.unknownNutrients?.map(field => field.toLowerCase().replace(/perbase$/, '')));
        const format = getLocalizedNumberFormatter(this.language());
        const amount = (field: string, value: number): string => {
            if (!Number.isFinite(value) || (value === 0 && unknown.has(field))) {
                return '—';
            }
            return `${unknown.has(field) ? '≈' : ''}${format.format(value)}`;
        };
        return {
            calories: amount('calories', meal.totalCalories),
            proteins: amount('proteins', meal.totalProteins),
            fats: amount('fats', meal.totalFats),
            carbs: amount('carbs', meal.totalCarbs),
            partial: unknown.size > 0,
        };
    });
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
        this.language();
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
        if (this.diary() && names.length === 0) {
            const comment = this.meal().comment?.trim() ?? '';
            return comment.length > 0 ? comment : this.translateService.instant('MEAL_TIMELINE.NO_ITEMS');
        }
        return names.length > 0 ? names.join(', ') : `${this.translateService.instant('MEAL_CARD.ITEM_COUNT')}: ${this.itemCount()}`;
    });
    protected readonly mealTime = computed(() => {
        const format = this.showDate() ? 'd MMM, HH:mm' : 'HH:mm';
        const locale = resolveAppLocale(this.language());
        const timeZone = this.timeZoneId();
        if (typeof timeZone === 'string' && timeZone.length > 0) {
            try {
                return new Intl.DateTimeFormat(locale, {
                    timeZone,
                    hourCycle: 'h23',
                    hour: '2-digit',
                    minute: '2-digit',
                    ...(this.showDate() ? { day: 'numeric', month: 'short' } : {}),
                }).format(new Date(this.meal().date));
            } catch {
                // A profile may use an IANA zone that this browser doesn't support yet.
            }
        }
        return formatDate(this.meal().date, format, locale);
    });
    protected readonly mealTitle = computed(() => {
        this.language();
        const mealType = this.meal().mealType?.trim();
        const normalizedMealType = mealType !== undefined && mealType.length > 0 ? mealType.toUpperCase() : 'OTHER';
        return this.translateService.instant(`MEAL_CARD.MEAL_TYPES.${normalizedMealType}`);
    });
    private readonly photos = createMealPhotos(this.meal, this.mealTitle);
    protected readonly coverImage = this.photos.coverImage;
    protected readonly collageImages = this.photos.collageImages;
    protected readonly hasPreviewImage = this.photos.hasPreviewImage;
    protected readonly previewImageCount = this.photos.previewImageCount;
    protected readonly diaryPlate = computed(() => diaryMealPlate(this.meal().mealType));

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
