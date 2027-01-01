import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    inject,
    Injector,
    input,
    linkedSignal,
    output,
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
    FdUiIconComponent,
} from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { cycleDateKey } from '../../../../shared/lib/cycle-calendar.utils';
import { formatDateInputValue } from '../../../../shared/lib/local-date.utils';
import type { CyclePredictions, CycleResponse } from '../../../../shared/models/cycle.data';
import { DashboardLocalDayFacade } from '../../lib/dashboard-local-day.facade';
import { CycleQuickCheckComponent } from './cycle-quick-check';
import { buildCycleWeek } from './cycle-week';

@Component({
    selector: 'fd-cycle-summary-card',
    imports: [
        FdUiEmptyStateComponent,
        FdUiCardFooterDirective,
        FdUiCardHeaderDirective,
        FdUiCardTitleDirective,
        RouterLink,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiIconComponent,
        CycleQuickCheckComponent,
    ],
    templateUrl: './cycle-summary-card.html',
    styleUrl: './cycle-summary-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CycleSummaryCardComponent {
    private readonly localDay = inject(DashboardLocalDayFacade);
    private readonly injector = inject(Injector);

    public readonly cycle = input.required<CycleResponse | null>();
    public readonly predictions = input.required<CyclePredictions | null>();
    public readonly referenceDate = input.required<Date | string | null>();
    public readonly isLoading = input.required<boolean>();
    public readonly setupAction = output();
    public readonly refresh = output();

    private readonly editButton = viewChild<FdUiButtonComponent>('editButton');
    protected readonly language = injectCurrentLanguage();
    private readonly reference = computed(() => cycleDateKey(this.referenceDate()));
    private readonly profileId = computed(() => this.cycle()?.id);
    protected readonly selected = linkedSignal(() => {
        this.profileId();
        return this.reference();
    });
    protected readonly editing = linkedSignal(() => {
        this.profileId();
        this.selected();
        return false;
    });
    protected readonly week = computed(() => {
        const cycle = this.cycle();
        const selected = this.selected();
        const reference = this.reference();
        if (cycle === null || selected === null || reference === null || cycleDateKey(cycle.trackingStartDate) === null) {
            return null;
        }
        return buildCycleWeek({
            cycle,
            reference,
            selected,
            predictions: this.predictions(),
            today: formatDateInputValue(this.localDay.today()),
            locale: this.language(),
        });
    });

    protected openEditor(): void {
        if (!this.isLoading() && this.week()?.future === false) {
            this.editing.set(true);
        }
    }

    protected closeEditor(saved = false): void {
        this.editing.set(false);
        if (saved) {
            this.refresh.emit();
        }
        afterNextRender(() => this.editButton()?.focus(), { injector: this.injector });
    }
}
