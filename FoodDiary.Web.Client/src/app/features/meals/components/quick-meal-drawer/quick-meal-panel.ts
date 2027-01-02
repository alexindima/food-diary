import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, input } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardSurfaceDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { fdUiAddLocalDays, fdUiParseLocalDate } from 'fd-ui-kit/date/fd-ui-date.utils';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import type { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { normalizeMealType } from '../../../../shared/lib/meal-type.util';
import { CurrentLocalDayService } from '../../../../shared/platform/current-local-day.service';
import { getDateInputValue } from '../../lib/meal-date-input.utils';
import { QuickMealService } from '../../lib/quick/quick-meal.service';
import { quickMealDisplayNutrition } from '../../lib/quick/quick-meal-nutrition';
import { QUICK_MACROS, quickMealImage } from './quick-meal-display';
import { QuickMealDrawerComponent } from './quick-meal-drawer';

const PREVIEW_COUNT = 2;

@Component({
    selector: 'fd-quick-meal-panel',
    imports: [FdUiCardSurfaceDirective, FdUiButtonComponent, FdUiIconComponent, TranslatePipe, LocalizedNumberPipe],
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
    protected readonly totals = computed(() => quickMealDisplayNutrition(this.draft.items()));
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
        const today = this.today();
        if (date === getDateInputValue(today)) {
            return { key: 'QUICK_MEAL.TODAY', text: null, today: true };
        }
        if (date === getDateInputValue(fdUiAddLocalDays(today, -1))) {
            return { key: 'QUICK_MEAL.YESTERDAY', text: null, today: false };
        }
        const local = fdUiParseLocalDate(date);
        const text = local?.toLocaleDateString(this.language(), {
            day: 'numeric',
            month: 'short',
            year: local.getFullYear() === today.getFullYear() ? undefined : 'numeric',
        });
        return { key: '', text: text ?? date, today: false };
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
