import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FdUiHintDirective } from 'fd-ui-kit/hint/fd-ui-hint.directive';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { CalendarDatePipe } from '../../../../shared/i18n/calendar-date.pipe';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { MeasurementSystemService } from '../../../../shared/measurements/measurement-system.service';
import { optionalCalendarDate } from '../../../../shared/models/semantics/date-value';
import { WEIGHT_INPUT_FRACTION_DIGITS } from '../../lib/weight-history.constants';
import type { BmiViewModel } from '../../lib/weight-history.types';
import { getWeightRemainingToGoal } from '../../lib/weight-history-progress.utils';

@Component({
    selector: 'fd-weight-history-overview-card',
    imports: [
        CalendarDatePipe,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiHintDirective,
        FdUiIconComponent,
        LocalizedNumberPipe,
        SkeletonComponent,
        TranslatePipe,
    ],
    templateUrl: './weight-history-overview-card.html',
    styleUrl: './weight-history-overview-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WeightHistoryOverviewCardComponent {
    private readonly measurements = inject(MeasurementSystemService);

    public readonly isLoading = input(false);
    public readonly currentWeight = input.required<number | null>();
    public readonly currentWeightDate = input.required<string | null>();
    public readonly desiredWeightKg = input.required<number | null>();
    public readonly startWeightKg = input.required<number | null>();
    public readonly heightCm = input.required<number | null>();
    public readonly bmi = input.required<BmiViewModel | null>();
    public readonly configureGoal = output();

    protected readonly locale = injectCurrentLanguage();
    protected readonly unitKey = this.measurements.weightUnitKey;
    protected readonly current = computed(() => this.displayWeight(this.currentWeight()));
    protected readonly target = computed(() => this.displayWeight(this.desiredWeightKg()));
    protected readonly measurementDate = computed(() => optionalCalendarDate(this.currentWeightDate()));
    protected readonly remaining = computed(() => {
        const weight = this.currentWeight();
        const target = this.desiredWeightKg();
        if (weight === null || target === null) {
            return null;
        }
        return this.displayWeight(getWeightRemainingToGoal(this.startWeightKg() ?? weight, weight, target));
    });
    protected readonly height = computed(() => {
        const cm = this.heightCm();
        if (cm === null) {
            return [];
        }
        if (this.measurements.system() === 'metric') {
            return [{ value: cm, unit: 'GENERAL.UNITS.CM' }];
        }
        const { feet, inches } = this.measurements.displayHeight(cm);
        return [
            { value: feet, unit: 'GENERAL.UNITS.FT' },
            { value: inches, unit: 'GENERAL.UNITS.IN' },
        ];
    });

    private displayWeight(kg: number | null): number | null {
        return kg === null ? null : this.measurements.displayWeight(kg, WEIGHT_INPUT_FRACTION_DIGITS);
    }
}
