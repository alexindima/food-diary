import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
    FdUiButtonComponent,
    FdUiDateInputComponent,
    FdUiDialogFooterDirective,
    FdUiDialogRef,
    FdUiDialogShellComponent,
    FdUiIconComponent,
} from 'fd-ui-kit';

import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { formatDateInputValue, parseLocalDateInputValue } from '../../../../shared/lib/local-date.utils';
import { CurrentLocalDayService } from '../../../../shared/platform/current-local-day.service';
import { ViewportService } from '../../../../shared/platform/viewport.service';
import { MealRepeatDayFacade } from '../../lib/repeat-day/meal-repeat-day.facade';
import { MealRepeatDayChoicesComponent } from './meal-repeat-day-choices';
import { MealRepeatDayTotalsComponent } from './meal-repeat-day-totals';

@Component({
    selector: 'fd-meal-repeat-day-dialog',
    imports: [
        FdUiButtonComponent,
        FdUiDateInputComponent,
        FdUiDialogFooterDirective,
        FdUiDialogShellComponent,
        FdUiIconComponent,
        TranslatePipe,
        SkeletonComponent,
        MealRepeatDayChoicesComponent,
        MealRepeatDayTotalsComponent,
    ],
    templateUrl: './meal-repeat-day-dialog.html',
    styleUrl: './meal-repeat-day-dialog.scss',
    providers: [MealRepeatDayFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealRepeatDayDialogComponent {
    protected readonly day = inject(MealRepeatDayFacade);
    private readonly ref = inject(FdUiDialogRef);
    private readonly translate = inject(TranslateService);
    private readonly clock = inject(CurrentLocalDayService);
    private readonly mobile = inject(ViewportService).isMobile;
    private readonly language = injectCurrentLanguage();

    protected readonly labels = computed(() => {
        const today = this.clock.today();
        if (formatDateInputValue(today) !== this.day.today) {
            return undefined;
        }

        const yesterday = new Date(today);
        yesterday.setDate(yesterday.getDate() - 1);
        const format = new Intl.DateTimeFormat(this.language(), { day: 'numeric', month: 'short' });
        const label = (key: string, date: Date): string => {
            const relative = this.translate.instant(key);
            return this.mobile() ? relative : `${relative}, ${format.format(date)}`;
        };

        return { today: label('QUICK_MEAL.TODAY', today), yesterday: label('QUICK_MEAL.YESTERDAY', yesterday) };
    });
    protected readonly saveKey = computed(() => {
        if (this.day.hasDuplicateSelected()) {
            return 'MEAL_LIST.REPEAT_DAY.AGAIN';
        }
        const count = this.day.summary().count;
        const plural = new Intl.PluralRules(this.language()).select(count).toUpperCase();
        return count === 0 ? 'COMMON.ADD' : `MEAL_LIST.REPEAT_DAY.ADD_${plural}`;
    });

    protected changeDate(field: 'source' | 'target', input: string | Date | null): void {
        const date = parseLocalDateInputValue(input);
        const day = date === null ? '' : formatDateInputValue(date);
        this.day.setDates(field === 'source' ? day : this.day.sourceDate(), field === 'target' ? day : this.day.targetDate());
    }

    protected cancel(): void {
        if (!this.day.saving()) {
            this.ref.close();
        }
    }
}
