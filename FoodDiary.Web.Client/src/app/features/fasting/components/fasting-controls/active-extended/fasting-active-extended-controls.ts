import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, model, output } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiInputComponent, type FdUiInputValue } from 'fd-ui-kit/input/fd-ui-input';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import {
    EXTEND_DAY_AND_HALF_HOURS,
    EXTEND_DAY_HOURS,
    MIN_FASTING_HOURS,
    REDUCE_LONG_HOURS,
    REDUCE_SHORT_HOURS,
} from '../../../../../shared/lib/fasting.constants';
import { MS_PER_HOUR } from '../../../../../shared/lib/time.constants';
import type { FastingSession } from '../../../../../shared/models/fasting.data';
import { normalizeFastingHours } from '../../../lib/fasting-input-normalization';
import { FASTING_HARD_STOP_THRESHOLD_HOURS } from '../../../lib/fasting-page.constants';
import type { FastingCustomActionState } from '../fasting-controls.types';

@Component({
    selector: 'fd-fasting-active-extended-controls',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiIconComponent, FdUiInputComponent],
    templateUrl: './fasting-active-extended-controls.html',
    styleUrl: '../fasting-controls.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        style: 'display: contents',
    },
})
export class FastingActiveExtendedControlsComponent {
    private readonly translate = inject(TranslateService);
    private readonly language = injectCurrentLanguage();

    protected readonly normalizeCustomHours = (value: number | null): number | null =>
        value === null ? null : normalizeFastingHours(value);

    public readonly session = input.required<FastingSession>();
    public readonly timeZone = input<string>();
    public readonly canExtendActiveSession = input.required<boolean>();
    public readonly isExtendPanelExpanded = input.required<boolean>();
    public readonly isReducePanelExpanded = input.required<boolean>();
    public readonly isCustomExtendExpanded = input.required<boolean>();
    public readonly isCustomReduceExpanded = input.required<boolean>();
    public readonly extendHours = model.required<number>();
    public readonly reduceHours = model.required<number>();
    public readonly maxReducibleHours = input.required<number>();
    public readonly isExtending = input.required<boolean>();
    public readonly isReducing = input.required<boolean>();
    public readonly isEnding = input.required<boolean>();

    public readonly extendPanelToggle = output();
    public readonly reducePanelToggle = output();
    public readonly extendDay = output();
    public readonly extend36Hours = output();
    public readonly customExtendShow = output();
    public readonly extendCustom = output();
    public readonly reduce4Hours = output();
    public readonly reduce8Hours = output();
    public readonly customReduceShow = output();
    public readonly reduceCustom = output();

    protected readonly extendHoursDraft = linkedSignal<number | null>(() => this.extendHours());
    protected readonly reduceHoursDraft = linkedSignal<number | null>(() => this.reduceHours());
    private readonly finishFormatter = computed(
        () =>
            new Intl.DateTimeFormat(this.language(), {
                timeZone: this.timeZone(),
                day: 'numeric',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
                hourCycle: 'h23',
            }),
    );
    protected readonly currentPlan = computed(() => this.adjustmentPreview(0));
    protected readonly extendDayPreview = computed(() => this.adjustmentPreview(EXTEND_DAY_HOURS));
    protected readonly extendLongPreview = computed(() => this.adjustmentPreview(EXTEND_DAY_AND_HALF_HOURS));
    protected readonly reduceShortPreview = computed(() => this.adjustmentPreview(-REDUCE_SHORT_HOURS));
    protected readonly reduceLongPreview = computed(() => this.adjustmentPreview(-REDUCE_LONG_HOURS));
    protected readonly extendCustomPreview = computed(() => this.adjustmentPreview(this.extendHoursDraft()));
    protected readonly reduceCustomPreview = computed(() => {
        const hours = this.reduceHoursDraft();
        return this.adjustmentPreview(hours === null ? null : -hours);
    });
    protected readonly customExtendActionState = computed<FastingCustomActionState>(() =>
        this.isCustomExtendExpanded()
            ? {
                  variant: 'primary',
                  fill: 'solid',
              }
            : {
                  variant: 'secondary',
                  fill: 'outline',
              },
    );
    protected readonly customReduceActionState = computed<FastingCustomActionState>(() =>
        this.isCustomReduceExpanded()
            ? {
                  variant: 'primary',
                  fill: 'solid',
              }
            : {
                  variant: 'secondary',
                  fill: 'outline',
              },
    );
    protected readonly actionsDisabled = computed(() => this.isExtending() || this.isReducing() || this.isEnding());
    protected readonly extendCustomDisabledReason = computed(() => {
        if (this.actionsDisabled()) {
            return 'DISABLED_HINTS.FASTING_BUSY';
        }
        return this.extendHoursDraft() === null ? 'FORM_ERRORS.REQUIRED' : null;
    });
    protected readonly reduceShortDisabledReason = computed(() => this.getReduceDisabledReason(REDUCE_SHORT_HOURS));
    protected readonly reduceLongDisabledReason = computed(() => this.getReduceDisabledReason(REDUCE_LONG_HOURS));
    protected readonly reduceMinimumDisabledReason = computed(() => this.getReduceDisabledReason(MIN_FASTING_HOURS));
    protected readonly reduceCustomDisabledReason = computed(() => this.getReduceDisabledReason(this.reduceHoursDraft()));

    private adjustmentPreview(delta: number | null): string {
        if (delta === null || -delta > this.maxReducibleHours()) {
            return '—';
        }
        const session = this.session();
        const hours = session.plannedDurationHours + delta;
        const formatter = this.finishFormatter();
        if (hours > FASTING_HARD_STOP_THRESHOLD_HOURS) {
            return this.translate.instant('FASTING.REDESIGN.ADJUSTMENT_LIMIT', { hours: FASTING_HARD_STOP_THRESHOLD_HOURS });
        }
        const finish = formatter.format(Date.parse(session.startedAtUtc) + hours * MS_PER_HOUR);
        return this.translate.instant('FASTING.REDESIGN.ADJUSTMENT_PREVIEW', { hours, finish });
    }

    private getReduceDisabledReason(hours: number | null): string | null {
        if (this.actionsDisabled()) {
            return 'DISABLED_HINTS.FASTING_BUSY';
        }
        if (hours === null) {
            return 'FORM_ERRORS.REQUIRED';
        }

        if (hours > this.maxReducibleHours()) {
            return 'DISABLED_HINTS.FASTING_REDUCE_UNAVAILABLE';
        }

        return null;
    }

    protected updateExtendHours(value: FdUiInputValue): void {
        const hours = typeof value === 'number' ? value : null;
        this.extendHoursDraft.set(hours);
        if (hours !== null) {
            this.extendHours.set(hours);
        }
    }

    protected updateReduceHours(value: FdUiInputValue): void {
        const hours = typeof value === 'number' ? value : null;
        this.reduceHoursDraft.set(hours);
        if (hours !== null) {
            this.reduceHours.set(hours);
        }
    }
}
