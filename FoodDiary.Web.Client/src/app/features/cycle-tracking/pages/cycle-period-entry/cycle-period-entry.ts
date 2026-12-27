import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDateInputComponent } from 'fd-ui-kit/date-input/fd-ui-date-input';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogShellComponent } from 'fd-ui-kit/dialog-shell/fd-ui-dialog-shell';
import { FdUiFormErrorComponent } from 'fd-ui-kit/form-error/fd-ui-form-error';

import { formatDateInputValue, parseLocalDateInputValue } from '../../../../shared/lib/local-date.utils';
import type { CycleResponse, MenstrualEpisode } from '../../../../shared/models/cycle.data';
import type { CycleProfileId } from '../../../../shared/models/semantics/entity-id';
import { CycleEpisodeFacade } from '../../lib/cycle-episode.facade';
import { CycleTrackingFacade } from '../../lib/cycle-tracking.facade';
import { toCycleDateKey } from '../../lib/cycle-tracking.mapper';

export type CyclePeriodAction = {
    profileId: CycleProfileId;
    date: string | null;
    episode: MenstrualEpisode | null;
};

@Component({
    selector: 'fd-cycle-period-entry',
    imports: [
        TranslatePipe,
        FdUiButtonComponent,
        FdUiDateInputComponent,
        FdUiDialogFooterDirective,
        FdUiDialogShellComponent,
        FdUiFormErrorComponent,
    ],
    templateUrl: './cycle-period-entry.html',
    styleUrl: './cycle-period-entry.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CyclePeriodEntryComponent {
    private readonly episodes = inject(CycleEpisodeFacade);
    private readonly facade = inject(CycleTrackingFacade);
    public readonly action = input.required<CyclePeriodAction>();
    public readonly today = input.required<Date>();
    public readonly cycle = input.required<CycleResponse>();
    public readonly saved = output<string>();
    public readonly cancelled = output();
    protected readonly saving = signal(false);
    protected readonly pending = computed(() => this.saving() || this.facade.isProfileMutationPending());
    protected readonly date = linkedSignal<string | Date | null>(() => this.action().date);
    protected readonly first = computed(() => {
        const { episode } = this.action();
        return episode === null ? undefined : toCycleDateKey(episode.startDate);
    });
    private readonly dateKey = computed(() => {
        const value = this.date();
        return value instanceof Date ? formatDateInputValue(value) : value;
    });
    protected readonly failure = linkedSignal(() => {
        this.dateKey();
        return false;
    });
    protected readonly error = computed(() => {
        const { episode } = this.action();
        if (episode?.id === this.facade.editingEpisodeId()) {
            return 'CYCLE_JOURNAL.EDIT_IN_PROGRESS';
        }
        const key = this.dateKey();
        if (key === null || key === '') {
            return null;
        }
        if (!this.isValidDate(key)) {
            return 'CYCLE_JOURNAL.INVALID_DATE';
        }
        if (this.overlaps(key, episode)) {
            return 'CYCLE_JOURNAL.OVERLAP';
        }
        return this.failure() ? 'CYCLE_TRACKING.EPISODE_SAVE_FAILED' : null;
    });
    protected readonly blocked = computed(
        () => this.pending() || this.dateKey() === null || this.dateKey() === '' || (this.error() !== null && !this.failure()),
    );

    private isValidDate(key: string): boolean {
        const date = parseLocalDateInputValue(key);
        return date !== null && formatDateInputValue(date) === key && date <= this.today() && key >= (this.first() ?? '');
    }

    private overlaps(key: string, episode: MenstrualEpisode | null): boolean {
        return (
            this.cycle().menstrualEpisodes?.some(
                item =>
                    item.id !== episode?.id &&
                    item.status === 1 &&
                    toCycleDateKey(item.startDate) <= key &&
                    toCycleDateKey(item.endDate ?? item.startDate) >= (this.first() ?? key),
            ) ?? false
        );
    }

    protected cancel(): void {
        if (!this.pending()) {
            this.cancelled.emit();
        }
    }

    protected async saveAsync(): Promise<void> {
        const action = this.action();
        const date = this.dateKey();
        this.failure.set(false);
        if (date === null || this.blocked() || action.profileId !== this.cycle().id) {
            return;
        }
        this.saving.set(true);
        const saved = await this.episodes.recordPeriodBoundaryAsync(action.profileId, date, action.episode);
        this.saving.set(false);
        if (action !== this.action()) {
            return;
        }
        if (saved) {
            this.saved.emit(date);
        } else {
            this.failure.set(true);
        }
    }
}
