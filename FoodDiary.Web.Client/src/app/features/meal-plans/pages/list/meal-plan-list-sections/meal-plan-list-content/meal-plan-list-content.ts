import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
    FdUiCardComponent,
    FdUiCardContentDirective,
    fdUiCardLoading,
    FdUiCardSkeletonDirective,
    FdUiCardSurfaceDirective,
    FdUiHintDirective,
} from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { map } from 'rxjs';

import { PageSkeletonComponent } from '../../../../../../components/shared/page-skeleton/page-skeleton';
import { SkeletonComponent } from '../../../../../../components/shared/skeleton/skeleton';
import { LocalizedNumberPipe } from '../../../../../../shared/i18n/localized-number.pipe';
import type { MealPlanId } from '../../../../../../shared/models/semantics/entity-id';
import { savedPlanId } from '../../../../lib/list/meal-plan-bookmarks.facade';
import type { MealPlanSource } from '../../../../lib/list/meal-plan-list-query';
import type { MealPlanCardViewModel } from '../../../../lib/meal-plan-view.mapper';
import type { DietType } from '../../../../models/meal-plan.data';

const LOADING_CARD_COUNT = 6;
const PLATES: Record<DietType, string> = {
    Mediterranean: '0',
    Balanced: '4',
    HighProtein: '2',
    Vegetarian: '3',
    LowCarb: '3',
    Keto: '4',
    Vegan: '5',
};

function cardCover(plan: MealPlanCardViewModel, failed: ReadonlySet<string>): { plate: string; cover: string; hasPhoto: boolean } {
    const plate = plan.mealsPerDay === 1 ? '1' : PLATES[plan.dietType];
    const photo = plan.coverImageUrl?.trim() ?? '';
    const hasPhoto = photo.length > 0 && !failed.has(photo);
    return { plate, hasPhoto, cover: hasPhoto ? photo : `/assets/images/meal-plans/plate-${plate}.svg` };
}

@Component({
    selector: 'fd-meal-plan-list-content',
    imports: [
        FdUiCardSurfaceDirective,
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        RouterLink,
        FdUiHintDirective,
        FdUiButtonComponent,
        LocalizedNumberPipe,
        TranslatePipe,
        FdUiIconComponent,
        PageSkeletonComponent,
        SkeletonComponent,
    ],
    templateUrl: './meal-plan-list-content.html',
    styleUrl: './meal-plan-list-content.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealPlanListContentComponent {
    private readonly translate = inject(TranslateService);
    protected readonly language = toSignal(this.translate.onLangChange.pipe(map(event => event.lang)), {
        initialValue: this.translate.getCurrentLang() ?? 'en',
    });
    public readonly hasResult = input.required<boolean>();
    public readonly isLoading = input.required<boolean>();
    public readonly plans = input.required<MealPlanCardViewModel[]>();
    public readonly pendingId = input<MealPlanId | null>(null);
    public readonly activeId = input<MealPlanId | null>(null);
    public readonly filtered = input(false);
    public readonly source = input<MealPlanSource>('all');
    public readonly filterReset = output();
    public readonly bookmarkToggle = output<MealPlanCardViewModel>();
    private readonly failedPhotos = linkedSignal({
        source: this.plans,
        computation: () => new Set<string>(),
    });
    protected readonly cardLoading = computed(() => fdUiCardLoading(this.isLoading(), this.hasResult()));
    protected readonly placeholders = Array.from({ length: LOADING_CARD_COUNT }, (_, index) => index);
    protected readonly busy = computed(() => this.pendingId() !== null || this.isLoading());
    protected readonly emptyLabelKey = computed(() => {
        if (this.filtered()) {
            return 'MEAL_PLANS.EMPTY_FILTERED';
        }
        return this.source() === 'saved' ? 'MEAL_PLANS.CATALOG_UI.EMPTY_MINE' : 'MEAL_PLANS.EMPTY';
    });
    protected readonly planCards = computed(() => {
        const rules = new Intl.PluralRules(this.language());
        const activeId = this.activeId();
        const failed = this.failedPhotos();
        return this.plans().map(plan => {
            const savedId = savedPlanId(plan);
            const active = plan.isActive === true || (savedId !== null && savedId === activeId);
            const count = plan.mealsPerDay ?? plan.totalRecipes + (plan.totalProducts ?? 0);
            const label =
                typeof plan.mealsPerDay === 'number'
                    ? 'MEAL_PLANS.CATALOG_UI.MEALS'
                    : (plan.totalProducts ?? 0) > 0
                      ? 'MEAL_PLANS.FOODS'
                      : 'MEAL_PLANS.RECIPES';
            return {
                ...plan,
                ...cardCover(plan, failed),
                active,
                saved: savedId !== null,
                hasAverage: Number.isFinite(plan.averageCaloriesPerDay),
                destination: savedId ?? plan.id,
                bookmarkKey: savedId === null ? 'MEAL_PLANS.CATALOG_UI.SAVE' : 'MEAL_PLANS.CATALOG_UI.REMOVE',
                daysLabelKey: `MEAL_PLANS.DAYS_${rules.select(plan.durationDays).toUpperCase()}`,
                count,
                countLabelKey: `${label}_${rules.select(count).toUpperCase()}`,
            };
        });
    });

    protected imageFailed(url: string, hasPhoto: boolean): void {
        if (hasPhoto) {
            this.failedPhotos.update(failed => new Set(failed).add(url));
        }
    }
}
