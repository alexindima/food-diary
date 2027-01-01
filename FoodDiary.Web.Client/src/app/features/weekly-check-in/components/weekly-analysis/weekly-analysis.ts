import {
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    inject,
    output,
    untracked,
    ViewContainerRef,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import {
    FdUiButtonComponent,
    FdUiCardComponent,
    FdUiCardContentDirective,
    fdUiCardLoading,
    FdUiCardSkeletonDirective,
    type FdUiDialogRef,
    FdUiDialogService,
    FdUiIconComponent,
} from 'fd-ui-kit';

import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import type { CalendarDate } from '../../../../shared/models/semantics/date-value';
import { WeeklyAnalysisFacade } from '../../lib/weekly-analysis.facade';
import type { AnalysisPeriod, WeeklyAnalysisId } from '../../models/weekly-analysis.data';
import { AnalysisDialogComponent, type AnalysisDialogMode } from './analysis-dialog';
import { AnalysisStatusComponent } from './analysis-status';
import { AnalysisTrialComponent } from './analysis-trial';

@Component({
    selector: 'fd-weekly-analysis',
    imports: [
        TranslatePipe,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiIconComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        SkeletonComponent,
        AnalysisTrialComponent,
        AnalysisStatusComponent,
    ],
    templateUrl: './weekly-analysis.html',
    styleUrl: './weekly-analysis.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WeeklyAnalysisComponent {
    protected readonly vm = inject(WeeklyAnalysisFacade);
    private readonly dialogs = inject(FdUiDialogService);
    private readonly container = inject(ViewContainerRef);
    private readonly destroyRef = inject(DestroyRef);
    private readonly language = injectCurrentLanguage();
    public readonly chooseWeek = output<CalendarDate>();
    private opened?: FdUiDialogRef<AnalysisDialogComponent, CalendarDate>;
    private openedLink: WeeklyAnalysisId | undefined;
    protected readonly trialInProgress = computed(() => {
        const data = this.vm.data();
        if (this.vm.linked() || data?.trial?.status !== 'pending' || data.trial.id === this.vm.erased()) {
            return false;
        }
        const active = this.vm.active() ?? null;
        return active?.id === data.trial.id || (active === null && data.availability === 'trial');
    });
    protected readonly trial = computed(() => {
        const trial = this.vm.data()?.trial;
        return this.trialInProgress() || (trial?.id !== this.vm.erased() && this.vm.active()?.trial !== true) ? trial : null;
    });
    protected readonly loading = computed(() => {
        // A newly selected report still needs its details even if the history list is ready.
        if (this.vm.details.isLoading()) {
            return fdUiCardLoading(true, this.vm.report() !== null);
        }
        return fdUiCardLoading(!this.vm.linked() && this.vm.history.isLoading(), this.vm.data() !== undefined);
    });
    protected readonly flags = computed(() => {
        const report = this.vm.report();
        const keys: string[] = [];
        if (report?.diaryChanged === true) {
            keys.push('WEEKLY_CHECK_IN.ANALYSIS.CHANGED_SHORT');
        }
        if (report?.limited === true) {
            keys.push('WEEKLY_CHECK_IN.ANALYSIS.LIMITED_SHORT');
        }
        return keys;
    });
    protected readonly preview = computed(() => {
        const report = this.vm.report();
        if (report === null) {
            return undefined;
        }
        const first = report.strengths[0] ?? report.observations[0];
        const text = (report.summary ?? first?.description ?? first?.title ?? '').trim();
        const sentences = new Intl.Segmenter(this.language(), { granularity: 'sentence' });
        return sentences.segment(text).containing(0)?.segment.trim();
    });
    // Foods in legacy focus items describe the original meal, not suggested additions.
    protected readonly additions = computed(() => this.vm.report()?.quality?.ideas[0]?.suggestedFoods?.join(', '));
    protected readonly titleKey = computed(() =>
        this.vm.active()?.trial === true && !this.trialInProgress()
            ? 'WEEKLY_CHECK_IN.ANALYSIS.TRIAL_REPORT'
            : 'WEEKLY_CHECK_IN.ANALYSIS.CARD_TITLE',
    );

    public constructor() {
        this.vm.historyRequested.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
            this.show('weeks');
        });
        afterRenderEffect(() => {
            const link = this.vm.linkId();
            const report = this.vm.report();
            if (link === undefined) {
                this.openedLink = undefined;
            } else if (link === report?.period.id && this.openedLink !== link) {
                this.openedLink = link;
                untracked(() => {
                    this.openReader(report.period);
                });
            }
        });
        this.destroyRef.onDestroy(() => this.opened?.close());
    }

    protected openReader(period: AnalysisPeriod): void {
        this.vm.browsing.set(this.vm.report()?.period.id === period.id ? null : period);
        this.show('reader');
    }

    private show(mode: AnalysisDialogMode): void {
        if (this.opened !== undefined) {
            this.opened.componentInstance?.mode.set(mode);
            return;
        }
        const dialog = this.dialogs.open<AnalysisDialogComponent, { mode: AnalysisDialogMode }, CalendarDate>(AnalysisDialogComponent, {
            preset: mode === 'weeks' ? 'list' : 'detail',
            size: mode === 'weeks' ? 'sm' : 'lg',
            viewContainerRef: this.container,
            data: { mode },
        });
        this.opened = dialog;
        dialog.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(start => {
            this.opened = undefined;
            this.vm.browsing.set(null);
            this.vm.before.set(undefined);
            this.vm.confirming.set(false);
            if (start !== undefined) {
                this.chooseWeek.emit(start);
            } else if (mode === 'reader' && this.vm.erased() !== this.vm.linkId()) {
                this.vm.clearLink();
            }
        });
    }
}
