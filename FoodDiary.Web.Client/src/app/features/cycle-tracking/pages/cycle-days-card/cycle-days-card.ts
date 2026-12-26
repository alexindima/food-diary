import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FdUiFormErrorComponent } from 'fd-ui-kit/form-error/fd-ui-form-error';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import type { CycleDayViewModel } from '../cycle-tracking-page-lib/cycle-tracking-page.types';
import { CycleDayItemComponent } from './cycle-day-item';

@Component({
    selector: 'fd-cycle-days-card',
    imports: [TranslatePipe, FdUiCardComponent, CycleDayItemComponent, FdUiFormErrorComponent, FdUiIconComponent, SkeletonComponent],
    templateUrl: './cycle-days-card.html',
    styleUrl: './cycle-days-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CycleDaysCardComponent {
    public readonly titleKey = input('CYCLE_TRACKING.DAYS_TITLE');
    public readonly isLoading = input.required<boolean>();
    public readonly items = input.required<CycleDayViewModel[]>();
    public readonly clearingDate = input<string | null>(null);
    public readonly clearError = input<string | null>(null);
    public readonly confirmingDate = input<string | null>(null);
    public readonly isMutationPending = input(false);
    public readonly confirmationError = input<string | null>(null);
    public readonly editDay = output<string>();
    public readonly clearDay = output<string>();
    public readonly confirmPeriodStart = output<string>();
    protected readonly requestPending = computed(() => this.clearingDate() !== null || this.confirmingDate() !== null);
}
