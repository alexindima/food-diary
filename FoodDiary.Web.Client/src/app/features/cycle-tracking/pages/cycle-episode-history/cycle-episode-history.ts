import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FdUiDateInputComponent } from 'fd-ui-kit/date-input/fd-ui-date-input';
import { FdUiFormDirective } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiFormErrorComponent } from 'fd-ui-kit/form-error/fd-ui-form-error';

import type { MenstrualEpisodeId } from '../../../../shared/models/semantics/entity-id';
import { CycleTrackingFacade } from '../../lib/cycle-tracking.facade';

@Component({
    selector: 'fd-cycle-episode-history',
    imports: [
        TranslatePipe,
        FdUiCardComponent,
        FormField,
        FdUiButtonComponent,
        FdUiFormDirective,
        FdUiDateInputComponent,
        FdUiFormErrorComponent,
    ],
    templateUrl: './cycle-episode-history.html',
    styleUrl: '../cycle-tracking-page.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { style: 'display: contents' },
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
    protected readonly menstrualEpisodes = computed(() =>
        this.facade.menstrualEpisodes().map(episode => ({
            ...episode,
            startLabel: this.episodeDateFormatter().format(new Date(episode.startDate)),
            endLabel:
                episode.endDate === null || episode.endDate === undefined || episode.endDate.length === 0
                    ? null
                    : this.episodeDateFormatter().format(new Date(episode.endDate)),
        })),
    );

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
