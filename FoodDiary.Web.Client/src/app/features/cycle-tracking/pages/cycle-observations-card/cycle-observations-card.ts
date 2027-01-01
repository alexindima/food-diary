import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiCardHeaderDirective, FdUiCardTitleDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FdUiEmptyStateComponent } from 'fd-ui-kit/empty-state/fd-ui-empty-state';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import type { CycleNutritionSummary, CycleResponse } from '../../../../shared/models/cycle.data';
import type { CycleObservationsViewModel } from '../cycle-tracking-page-lib/cycle-tracking-page.types';
import { buildWeeklyObservations, nutritionPreview } from './cycle-observations.mapper';

@Component({
    selector: 'fd-cycle-observations-card',
    imports: [
        FdUiCardHeaderDirective,
        FdUiCardTitleDirective,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiEmptyStateComponent,
        FdUiIconComponent,
    ],
    templateUrl: './cycle-observations-card.html',
    styleUrl: './cycle-observations-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[attr.data-nutrition]': "nutrition() ? '' : null" },
})
export class CycleObservationsCardComponent {
    private readonly translate = inject(TranslateService);
    private readonly languageChange = toSignal(this.translate.onLangChange);

    public readonly cycle = input.required<CycleResponse>();
    public readonly today = input.required<Date>();
    public readonly locale = input.required<string>();
    public readonly observationsView = input.required<CycleObservationsViewModel>();
    public readonly nutritionSummary = input<CycleNutritionSummary | null>(null);
    public readonly pending = input(false);
    public readonly journalRequested = output();
    public readonly dateSelected = output<string>();
    public readonly nutritionRequested = output();

    protected readonly week = computed(() => buildWeeklyObservations(this.cycle(), this.today(), this.locale()));
    protected readonly periodKey = computed(() => (this.week().tracked > 0 ? 'CYCLE_INSIGHTS.LOGGED_DAYS' : 'CYCLE_INSIGHTS.LAST_WEEK'));
    protected readonly days = computed(() => {
        this.languageChange();
        return this.week().days.map(day => {
            const labels = day.labelKeys.map(key => this.translate.instant(key));
            if (day.additional > 0) {
                labels.push(this.translate.instant('CYCLE_INSIGHTS.MORE', { count: day.additional }));
            }
            return { date: day.date, dateLabel: day.dateLabel, summary: labels.join(' · ') };
        });
    });
    protected readonly nutrition = computed(() => nutritionPreview(this.cycle(), this.nutritionSummary()));
    protected readonly emptyKey = computed(() => {
        if (this.week().days.length > 0 || this.week().rows.length > 0) {
            return null;
        }
        if (this.week().tracked > 0) {
            return 'CYCLE_INSIGHTS.NO_SYMPTOMS';
        }
        return this.observationsView().trackedDayCount > 0 ? 'CYCLE_INSIGHTS.NO_RECENT_LOGS' : 'CYCLE_INSIGHTS.NO_LOGS';
    });
}
