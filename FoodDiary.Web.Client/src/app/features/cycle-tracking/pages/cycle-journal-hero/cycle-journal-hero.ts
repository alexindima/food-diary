import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardSurfaceDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import type { CycleResponse, MenstrualEpisode } from '../../../../shared/models/cycle.data';
import { CycleSceneComponent } from '../../components/cycle-scene/cycle-scene';
import type { CycleOverviewViewModel, CyclePredictionViewModel } from '../cycle-tracking-page-lib/cycle-tracking-page.types';
import { buildJournalHero } from './cycle-journal-hero.model';

@Component({
    selector: 'fd-cycle-journal-hero',
    imports: [FdUiCardSurfaceDirective, CycleSceneComponent, TranslatePipe, FdUiButtonComponent, FdUiIconComponent],
    templateUrl: './cycle-journal-hero.html',
    styleUrl: './cycle-journal-hero.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CycleJournalHeroComponent {
    public readonly cycle = input.required<CycleResponse>();
    public readonly overview = input.required<CycleOverviewViewModel>();
    public readonly today = input.required<Date>();
    public readonly locale = input.required<string>();
    public readonly prediction = input.required<CyclePredictionViewModel | null>();
    public readonly pending = input.required<boolean>();
    public readonly settingsPending = input(false);

    public readonly logDay = output();
    public readonly settingsRequested = output();
    public readonly startPeriod = output();
    public readonly endPeriod = output<MenstrualEpisode>();
    public readonly forecastRequested = output();
    public readonly historyRequested = output();

    protected readonly view = computed(() =>
        buildJournalHero({
            cycle: this.cycle(),
            overview: this.overview(),
            today: this.today(),
            locale: this.locale(),
            prediction: this.prediction(),
        }),
    );

    protected recordPeriod(): void {
        const { openEpisode, periodAction } = this.view();
        if (periodAction === null || this.pending()) {
            return;
        }
        if (openEpisode !== null) {
            this.endPeriod.emit(openEpisode);
        } else {
            this.startPeriod.emit();
        }
    }
}
