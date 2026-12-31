import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiInputComponent, FdUiSelectComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { formatDateInputValue } from '../../../../shared/lib/local-date.utils';
import { MEAL_TYPE_OPTIONS } from '../../../../shared/lib/meal-type.util';
import { diaryOpenPeriod, shiftDay } from '../../lib/list/diary-calendar';
import type { MealListStructuredFilters } from '../../lib/list/meal-list.facade';

const WEEK = 7;
const TWO_WEEKS = 14;
const MONTH = 30;
@Component({
    selector: 'fd-diary-search',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiSelectComponent, FdUiInputComponent],
    templateUrl: './diary-search.html',
    styleUrl: './diary-search.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DiarySearchComponent {
    private readonly translate = inject(TranslateService);
    public readonly query = input.required<MealListStructuredFilters>();
    public readonly today = input.required<Date>();
    public readonly queryChange = output<string>();
    public readonly typeChange = output<string>();
    public readonly period = output<number>();
    public readonly advanced = output();
    protected readonly text = linkedSignal(() => this.query().search ?? '');
    private readonly language = injectCurrentLanguage();
    private readonly presets = [WEEK, TWO_WEEKS, MONTH];
    protected readonly rangeLabel = computed(() => {
        const period = diaryOpenPeriod(this.query().dateRange, this.language(), this.today().getFullYear(), 'short');
        return period === null ? this.translate.instant('MEAL_LIST.RANGE') : this.translate.instant(period.key, { date: period.label });
    });
    protected readonly selectedPeriod = computed(() => {
        const range = this.query().dateRange;
        if (range === null) {
            return 0;
        }
        if (range.start === null || range.end === null || formatDateInputValue(range.end) !== formatDateInputValue(this.today())) {
            return null;
        }
        const date = formatDateInputValue(range.start);
        return this.presets.find(n => date === formatDateInputValue(shiftDay(this.today(), 1 - n))) ?? null;
    });
    protected readonly periods = computed(() => {
        this.language();
        return [
            ...this.presets.map(value => ({ value, label: this.translate.instant('MEAL_LIST.DAYS', { count: value }) })),
            { value: 0, label: this.translate.instant('MEAL_LIST.ALL_TIME') },
            { value: -1, label: this.translate.instant('MEAL_LIST.RANGE') },
        ];
    });
    protected readonly selectedType = computed(() => (this.query().mealTypes.length > 1 ? 'many' : (this.query().mealTypes[0] ?? 'all')));
    protected readonly types = computed(() => {
        this.language();
        return [
            { value: 'all', label: this.translate.instant('MEAL_LIST.ALL_TYPES') },
            ...MEAL_TYPE_OPTIONS.map(value => ({ value, label: this.translate.instant(`MEAL_TYPES.${value}`) })),
            ...(this.selectedType() === 'many' ? [{ value: 'many', label: this.translate.instant('MEAL_LIST.SEVERAL') }] : []),
        ];
    });
    protected setRange(value: number, picker: FdUiSelectComponent<number>): void {
        if (value < 0) {
            // This option opens a dialog. Keep the applied period until the user confirms it.
            picker.value.set(this.selectedPeriod());
            this.advanced.emit();
        } else {
            this.period.emit(value);
        }
    }
    protected setType(value: string): void {
        if (value === 'many') {
            this.advanced.emit();
        } else {
            this.typeChange.emit(value === 'all' ? '' : value);
        }
    }
    protected search(value: string | number | null): void {
        this.text.set(String(value ?? ''));
        this.queryChange.emit(this.text());
    }
}
