import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiIconComponent } from 'fd-ui-kit';

import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { resolveTranslateLanguage } from '../../../../shared/i18n/translate-language.utils';
import { requiredAt } from '../../../../shared/lib/required-at';
import { calculateDaySummaryPercent } from '../day-nutrition-summary.utils';
import type { DaySummaryMeal } from '../day-summary.types';
import { buildPulseTrace, pulseCursorAt } from './day-summary-pulse.utils';

const ICONS: Record<DaySummaryMeal['icon'], string> = {
    sun: 'wb_sunny',
    dish: 'restaurant',
    apple: 'apple',
    moon: 'dark_mode',
};
let nextId = 0;

@Component({
    selector: 'fd-day-summary-pulse',
    imports: [LocalizedNumberPipe, TranslatePipe, FdUiButtonComponent, FdUiIconComponent],
    templateUrl: './day-summary-pulse.html',
    styleUrl: './day-summary-pulse.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DaySummaryPulseComponent {
    private readonly translate = inject(TranslateService);

    public readonly meals = input.required<readonly DaySummaryMeal[]>();
    public readonly goal = input.required<number>();
    public readonly index = input.required<number>();
    public readonly position = input.required<number>();
    public readonly opacity = input.required<number>();
    public readonly calories = input.required<number>();
    public readonly interactive = input.required<boolean>();
    public readonly seek = output<number>();

    protected readonly id = `day-pulse-${nextId++}`;
    protected readonly language = computed(() => resolveTranslateLanguage(this.translate));
    protected readonly single = computed(() => this.meals().length === 1);
    protected readonly meal = computed(() => requiredAt(this.meals(), this.index()));
    protected readonly icon = computed(() => ICONS[this.meal().icon]);
    protected readonly trace = computed(() => buildPulseTrace(this.meals(), this.goal()));
    protected readonly cursor = computed(() => pulseCursorAt(this.trace().points, this.position(), this.goal()));
    protected readonly progress = computed(() => calculateDaySummaryPercent(this.calories(), this.goal()));
    protected readonly share = computed(() => calculateDaySummaryPercent(this.meal().calories, this.trace().total));
    protected readonly selectedTotal = computed(() => requiredAt(this.trace().points, this.index()).sum);

    protected select(index: number): void {
        if (this.interactive() && index >= 0 && index < this.meals().length && index !== this.index()) {
            this.seek.emit(index);
        }
    }
}
