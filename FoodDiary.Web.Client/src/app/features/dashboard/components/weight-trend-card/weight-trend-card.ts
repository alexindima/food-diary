import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    inject,
    Injector,
    input,
    linkedSignal,
    viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import {
    FdUiButtonComponent,
    FdUiCardFooterDirective,
    FdUiCardHeaderDirective,
    FdUiCardTitleDirective,
    FdUiEmptyStateComponent,
    FdUiHintDirective,
    FdUiIconComponent,
} from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { formatDateValue, parseCalendarDateUtc } from '../../../../shared/lib/local-date.utils';
import { measurementDateInputValue } from '../../../../shared/lib/measurement-date.utils';
import { MeasurementSystemService } from '../../../../shared/measurements/measurement-system.service';
import type { DashboardMeasurementKind } from '../../lib/dashboard-measurement.facade';
import { DashboardMeasurementOrigin } from '../../lib/dashboard-measurement-origin';
import { MeasurementChartComponent } from './measurement-chart';
import { MeasurementPanelComponent } from './measurement-panel';
import { chartPoints, measurementBounds, measurementValue, measurementWindow, type WeightTrendPoint } from './weight-trend-card.config';

export type { WeightTrendPoint } from './weight-trend-card.config';

@Component({
    selector: 'fd-weight-trend-card',
    imports: [
        FdUiEmptyStateComponent,
        FdUiCardFooterDirective,
        FdUiCardHeaderDirective,
        FdUiCardTitleDirective,
        RouterLink,
        LocalizedNumberPipe,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiHintDirective,
        FdUiIconComponent,
        MeasurementChartComponent,
        MeasurementPanelComponent,
    ],
    templateUrl: './weight-trend-card.html',
    styleUrl: './weight-trend-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WeightTrendCardComponent {
    private readonly injector = inject(Injector);
    private readonly units = inject(MeasurementSystemService);
    private readonly entryAction = viewChild.required<FdUiButtonComponent>('entryAction');
    protected readonly locale = injectCurrentLanguage();
    public readonly title = input<string>('WEIGHT_CARD.TITLE');
    public readonly currentWeight = input.required<number | null>();
    public readonly day = input.required<string>();
    public readonly currentDate = input<string | null>(null);
    public readonly change = input.required<number | null>();
    public readonly actionLabelKey = input<string>('WEIGHT_TREND_CARD.ADD_WEIGHT');
    public readonly actionRoute = input<string>('/weight-history');
    public readonly firstMeasurementKey = input<string>('WEIGHT_TREND_CARD.FIRST_MEASUREMENT');
    public readonly points = input.required<WeightTrendPoint[]>();
    public readonly isLoading = input.required<boolean>();
    public readonly measurementKind = input<DashboardMeasurementKind>('weight');
    public readonly emptyStateKey = input<string>('WEIGHT_TREND_CARD.NO_DATA');
    public readonly iconName = input<string>('monitor_weight');
    public readonly accentColor = input<string>('var(--fd-color-blue-500)');
    public readonly targetValue = input<number | null>(null);

    protected readonly historyOrigin = computed(() => new DashboardMeasurementOrigin(this.measurementKind()));
    protected readonly entryOpen = linkedSignal({
        source: () => [this.day(), this.measurementKind(), this.units.system()],
        computation: () => false,
    });
    protected readonly period = computed(() => measurementWindow(this.day(), this.locale()));
    protected readonly measurementPoints = computed(() =>
        chartPoints(this.points(), this.period(), this.locale(), value => this.display(value)),
    );
    protected readonly measurementCount = computed(() => this.measurementPoints().length);
    protected readonly showChart = computed(() => this.measurementCount() >= 2);
    protected readonly sparseHintKey = computed(() => {
        if (this.measurementCount() === 1) {
            return this.firstMeasurementKey();
        }
        return this.measurementKind() === 'weight' ? 'WEIGHT_TREND_CARD.WEIGHT_HINT' : 'WEIGHT_TREND_CARD.WAIST_HINT';
    });
    protected readonly hasEntry = computed(
        () => measurementDateInputValue(this.currentDate() ?? '') === this.day() || this.measurementPoints().at(-1)?.xPosition === 1,
    );
    protected readonly entryLabelKey = computed(() => {
        if (this.displayCurrentValue() === null) {
            return 'WEIGHT_TREND_CARD.ADD_MEASUREMENT';
        }
        return this.hasEntry() ? 'WEIGHT_TREND_CARD.EDIT' : 'WEIGHT_TREND_CARD.MEASURE';
    });
    protected readonly actionKey = computed(() => {
        if (!this.hasEntry()) {
            return this.actionLabelKey();
        }
        return this.measurementKind() === 'weight' ? 'WEIGHT_TREND_CARD.EDIT_WEIGHT' : 'WEIGHT_TREND_CARD.EDIT_WAIST';
    });
    protected readonly measurementDateLabel = computed(() => {
        const date = parseCalendarDateUtc(this.currentDate());
        return formatDateValue(date, this.locale(), {
            day: 'numeric',
            month: 'long',
            year: date?.getUTCFullYear() === parseCalendarDateUtc(this.day())?.getUTCFullYear() ? undefined : 'numeric',
            timeZone: 'UTC',
        });
    });
    protected readonly displayTarget = computed(() => {
        const value = this.targetValue();
        return value !== null && Number.isFinite(value) && value > 0 ? this.display(value) : null;
    });
    protected readonly chartBounds = computed(() =>
        measurementBounds(
            this.measurementPoints().map(point => point.value),
            this.displayTarget(),
        ),
    );
    protected readonly formattedChangeValue = computed(() => {
        const delta = this.display(this.change() ?? 0);
        if (delta === 0 || !Number.isFinite(delta)) {
            return null;
        }
        return new Intl.NumberFormat(this.locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'always' }).format(
            delta,
        );
    });
    protected readonly displayCurrentValue = computed(() => {
        const value = this.currentWeight();
        return value === null || !Number.isFinite(value) ? null : this.display(value);
    });
    protected readonly displayUnitKey = computed(() =>
        this.measurementKind() === 'weight' ? this.units.weightUnitKey() : this.units.lengthUnitKey(),
    );

    protected open(): void {
        if (!this.isLoading()) {
            this.entryOpen.set(true);
        }
    }

    protected dismiss(): void {
        this.entryOpen.set(false);
        afterNextRender(
            () => {
                this.entryAction().focus();
            },
            { injector: this.injector },
        );
    }

    private display(value: number): number {
        return measurementValue(this.units, this.measurementKind(), value);
    }
}
