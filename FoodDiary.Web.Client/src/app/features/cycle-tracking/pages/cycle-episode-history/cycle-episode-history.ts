import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDateInputComponent } from 'fd-ui-kit/date-input/fd-ui-date-input';
import { FdUiEmptyStateComponent } from 'fd-ui-kit/empty-state/fd-ui-empty-state';
import { FdUiFormDirective } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiFormErrorComponent } from 'fd-ui-kit/form-error/fd-ui-form-error';
import { FdUiHintDirective } from 'fd-ui-kit/hint/fd-ui-hint.directive';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiMenuComponent } from 'fd-ui-kit/menu/fd-ui-menu';
import { FdUiMenuItemComponent } from 'fd-ui-kit/menu/fd-ui-menu-item';
import { FdUiMenuTriggerDirective } from 'fd-ui-kit/menu/fd-ui-menu-trigger.directive';

import { MENSTRUAL_EPISODE_STATUS_CONFIRMED } from '../../../../shared/models/cycle.data';
import type { MenstrualEpisodeId } from '../../../../shared/models/semantics/entity-id';
import { CycleTrackingFacade } from '../../lib/cycle-tracking.facade';

@Component({
    selector: 'fd-cycle-episode-history',
    imports: [
        TranslatePipe,
        FormField,
        FdUiButtonComponent,
        FdUiFormDirective,
        FdUiDateInputComponent,
        FdUiFormErrorComponent,
        FdUiEmptyStateComponent,
        FdUiHintDirective,
        FdUiIconComponent,
        FdUiMenuComponent,
        FdUiMenuItemComponent,
        FdUiMenuTriggerDirective,
    ],
    templateUrl: './cycle-episode-history.html',
    styleUrl: './cycle-episode-history.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CycleEpisodeHistoryComponent {
    private readonly facade = inject(CycleTrackingFacade);
    public readonly appLocale = input.required<string>();
    public readonly deleteRequested = output<MenstrualEpisodeId>();
    protected readonly isProfileMutationPending = this.facade.isProfileMutationPending;
    protected readonly isSavingEpisode = this.facade.isSavingEpisode;
    protected readonly isEpisodeBusy = this.facade.isEpisodeBusy;
    protected readonly episodeError = this.facade.episodeError;
    protected readonly excludingEpisodeId = this.facade.excludingEpisodeId;
    protected readonly deletingEpisodeId = this.facade.deletingEpisodeId;
    protected readonly editingEpisodeId = this.facade.editingEpisodeId;
    protected readonly episodeForm = this.facade.episodeForm;
    protected readonly episodeEndDateError = computed(() => {
        const field = this.episodeForm.endDate();
        const touched = field.touched() || this.episodeForm.startDate().touched();
        return touched && field.errors().some(error => error.kind === 'dateOrder') ? 'CYCLE_TRACKING.EPISODE_DATE_ORDER' : null;
    });

    private readonly episodeDateFormatter = computed(
        () =>
            new Intl.DateTimeFormat(this.appLocale(), {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
                timeZone: 'UTC',
            }),
    );
    protected readonly menstrualEpisodes = computed(() => {
        const formatter = this.episodeDateFormatter();
        return this.facade.menstrualEpisodes().map(episode => {
            const start = new Date(episode.startDate);
            const end =
                episode.endDate === null || episode.endDate === undefined || episode.endDate.length === 0
                    ? null
                    : new Date(episode.endDate);
            const notes: string[] = [];
            if (end === null) {
                notes.push('CYCLE_TRACKING.EPISODE_OPEN_END');
            }
            if (episode.excludedFromPredictions) {
                notes.push('CYCLE_TRACKING.EPISODE_EXCLUDED');
            }
            return {
                id: episode.id,
                dateLabel: end === null ? formatter.format(start) : formatter.formatRange(start, end),
                confirmed: episode.status === MENSTRUAL_EPISODE_STATUS_CONFIRMED,
                excludedFromPredictions: episode.excludedFromPredictions,
                notes,
            };
        });
    });

    protected editMenstrualEpisode(episodeId: MenstrualEpisodeId): void {
        this.facade.editMenstrualEpisode(episodeId);
    }

    protected cancelMenstrualEpisodeEdit(): void {
        this.facade.cancelMenstrualEpisodeEdit();
    }

    protected toggleMenstrualEpisodePrediction(episodeId: MenstrualEpisodeId): void {
        void this.facade.toggleMenstrualEpisodePredictionAsync(episodeId);
    }
}
