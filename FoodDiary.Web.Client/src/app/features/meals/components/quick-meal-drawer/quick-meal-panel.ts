import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, input } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import type { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { normalizeMealType } from '../../../../shared/lib/meal-type.util';
import { CurrentLocalDayService } from '../../../../shared/platform/current-local-day.service';
import { getDateInputValue } from '../../lib/meal-date-input.utils';
import { QuickMealService } from '../../lib/quick/quick-meal.service';
import { quickMealNutrition } from '../../lib/quick/quick-meal-nutrition';
import { QUICK_MACROS, quickMealImage } from './quick-meal-display';
import { QuickMealDrawerComponent } from './quick-meal-drawer';

const PREVIEW_COUNT = 2;

@Component({
    selector: 'fd-quick-meal-panel',
    imports: [FdUiButtonComponent, FdUiIconComponent, TranslatePipe, LocalizedNumberPipe],
    templateUrl: './quick-meal-panel.html',
    styleUrl: './quick-meal-panel.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class QuickMealPanelComponent {
    private readonly destroyRef = inject(DestroyRef);
    private readonly dialogs = inject(FdUiDialogService);
    private readonly today = inject(CurrentLocalDayService).today;
    protected readonly draft = inject(QuickMealService);
    public readonly visible = input(true);
    protected readonly language = injectCurrentLanguage();
    protected readonly macros = QUICK_MACROS;
    protected readonly mealTypeKey = computed(() => `MEAL_TYPES.${normalizeMealType(this.draft.details().mealType) ?? 'OTHER'}`);
    protected readonly totals = computed(() => quickMealNutrition(this.draft.items()));
    protected readonly images = computed(() =>
        this.draft
            .items()
            .slice(0, PREVIEW_COUNT)
            .map(item => ({ key: item.key, url: quickMealImage(item) })),
    );
    protected readonly more = computed(() => this.draft.items().length - PREVIEW_COUNT);
    protected readonly itemsLabel = computed(
        () => `QUICK_MEAL.ITEMS_${new Intl.PluralRules(this.language()).select(this.draft.items().length).toUpperCase()}`,
    );
    protected readonly dateLabel = computed(() => {
        const date = this.draft.details().date;
        if (date === getDateInputValue(this.today())) {
            return null;
        }
        const local = new Date(`${date}T12:00`);
        return Number.isFinite(local.getTime()) ? local.toLocaleDateString(this.language(), { day: 'numeric', month: 'short' }) : date;
    });
    private editor?: FdUiDialogRef<QuickMealDrawerComponent>;

    public constructor() {
        effect(() => {
            if (!this.visible()) {
                this.editor?.close();
            }
        });
        this.destroyRef.onDestroy(() => this.editor?.close());
    }

    protected open(): void {
        if (this.editor !== undefined || !this.draft.hasItems()) {
            return;
        }
        this.editor = this.dialogs.open(QuickMealDrawerComponent, { preset: 'form', size: 'md' });
        this.editor
            .afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => {
                this.editor = undefined;
            });
    }
}
