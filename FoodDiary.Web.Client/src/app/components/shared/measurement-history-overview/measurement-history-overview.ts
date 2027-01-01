import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent, FdUiCardContentDirective, type FdUiCardLoading, FdUiCardSkeletonDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiHintDirective } from 'fd-ui-kit/hint/fd-ui-hint.directive';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { CalendarDatePipe } from '../../../shared/i18n/calendar-date.pipe';
import { injectCurrentLanguage } from '../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../shared/i18n/localized-number.pipe';
import { getMeasurementRemainingToGoal } from '../../../shared/measurements/measurement-goal';
import { MeasurementSystemService } from '../../../shared/measurements/measurement-system.service';
import { optionalCalendarDate } from '../../../shared/models/semantics/date-value';
import { SkeletonComponent } from '../skeleton/skeleton';

type BodyIndex = {
    value: number;
    status: { labelKey: string; descriptionKey: string };
};

const LABELS = {
    weight: {
        tourId: 'weight-history-goal',
        icon: 'monitor_weight',
        summary: 'WEIGHT_HISTORY.SUMMARY_TITLE',
        noMeasurements: 'WEIGHT_HISTORY.NO_MEASUREMENTS',
        latest: 'WEIGHT_HISTORY.LAST_MEASUREMENT',
        goalTitle: 'WEIGHT_HISTORY.GOAL_TITLE',
        unset: 'WEIGHT_HISTORY.GOAL_UNSET',
        set: 'WEIGHT_HISTORY.GOAL_SET',
        edit: 'WEIGHT_HISTORY.EDIT_GOAL',
        toGoal: 'WEIGHT_HISTORY.TO_GOAL',
        reached: 'WEIGHT_HISTORY.GOAL_REACHED',
        height: 'WEIGHT_HISTORY.HEIGHT',
        index: 'WEIGHT_HISTORY.BMI_SHORT',
        indexTitle: 'WEIGHT_HISTORY.BMI_CARD_TITLE',
        note: 'WEIGHT_HISTORY.BMI_NOTE',
        missing: 'WEIGHT_HISTORY.BMI_NO_DATA',
        digits: 1,
    },
    waist: {
        tourId: 'waist-history-goal',
        icon: 'straighten',
        summary: 'WAIST_HISTORY.SUMMARY_TITLE',
        noMeasurements: 'WAIST_HISTORY.NO_MEASUREMENTS',
        latest: 'WAIST_HISTORY.LAST_MEASUREMENT',
        goalTitle: 'WAIST_HISTORY.GOAL_TITLE',
        unset: 'WAIST_HISTORY.GOAL_UNSET',
        set: 'WAIST_HISTORY.GOAL_SET',
        edit: 'WAIST_HISTORY.EDIT_GOAL',
        toGoal: 'WAIST_HISTORY.TO_GOAL',
        reached: 'WAIST_HISTORY.GOAL_REACHED',
        height: 'WAIST_HISTORY.HEIGHT',
        index: 'WAIST_HISTORY.WHT_SHORT',
        indexTitle: 'WAIST_HISTORY.WHT_CARD_TITLE',
        note: 'WAIST_HISTORY.WHT_NOTE',
        missing: 'WAIST_HISTORY.WHT_NO_DATA',
        digits: 2,
    },
} as const;

const DISPLAY_PRECISION = 2;
const DISPLAY_MINIMUM = 0.01;

@Component({
    selector: 'fd-measurement-history-overview',
    imports: [
        CalendarDatePipe,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        FdUiHintDirective,
        FdUiIconComponent,
        LocalizedNumberPipe,
        SkeletonComponent,
        TranslatePipe,
    ],
    templateUrl: './measurement-history-overview.html',
    styleUrl: './measurement-history-overview.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MeasurementHistoryOverviewComponent {
    private readonly measurements = inject(MeasurementSystemService);

    public readonly loading = input<FdUiCardLoading>('idle');
    public readonly metric = input.required<keyof typeof LABELS>();
    public readonly latest = input.required<number | null>();
    public readonly latestDate = input.required<string | null>();
    public readonly goal = input.required<number | null>();
    public readonly start = input.required<number | null>();
    public readonly heightCm = input.required<number | null>();
    public readonly index = input.required<BodyIndex | null>();
    public readonly configureGoal = output();

    protected readonly locale = injectCurrentLanguage();
    protected readonly labels = computed(() => LABELS[this.metric()]);
    protected readonly unitKey = computed(() =>
        this.metric() === 'weight' ? this.measurements.weightUnitKey() : this.measurements.lengthUnitKey(),
    );
    protected readonly current = computed(() => this.display(this.latest()));
    protected readonly target = computed(() => this.display(this.goal()));
    protected readonly measurementDate = computed(() => optionalCalendarDate(this.latestDate()));
    protected readonly remaining = computed(() => {
        const current = this.latest();
        const goal = this.goal();
        if (current === null || goal === null) {
            return null;
        }
        const amount = getMeasurementRemainingToGoal(this.start() ?? current, current, goal);
        if (amount === 0) {
            return 0 as const;
        }
        // A centimetre fraction can round to zero inches before the goal is reached.
        const value = this.display(amount);
        return { value: value === 0 ? DISPLAY_MINIMUM : value, belowMinimum: value === 0 };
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

    private display(value: number | null): number | null {
        if (value === null) {
            return null;
        }
        return this.metric() === 'weight'
            ? this.measurements.displayWeight(value, DISPLAY_PRECISION)
            : this.measurements.displayLength(value, DISPLAY_PRECISION);
    }
}
