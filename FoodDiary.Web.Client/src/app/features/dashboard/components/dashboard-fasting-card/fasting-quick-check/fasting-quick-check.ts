import { HttpErrorResponse } from '@angular/common/http';
import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    inject,
    input,
    output,
    signal,
    viewChild,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { HTTP_STATUS } from 'fd-api/http-status';
import {
    FdUiButtonComponent,
    FdUiCardFooterDirective,
    FdUiCardHeaderDirective,
    FdUiCardTitleDirective,
    FdUiEmojiPickerComponent,
    FdUiIconComponent,
} from 'fd-ui-kit';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { runTrackedRequest } from '../../../../../shared/lib/run-tracked-request';
import { getRecordProperty, getStringProperty } from '../../../../../shared/lib/unknown-value.utils';
import type { FastingSession } from '../../../../../shared/models/fasting.data';
import { FASTING_CHECK_IN_ACTIONS, type FastingRatings } from '../../../../fasting/contracts/fasting-check-in-actions';

const METRICS = ['HUNGER', 'ENERGY', 'MOOD'] as const;
const LEVEL_COUNT = 5;
const LEVELS = Array.from({ length: LEVEL_COUNT }, (_, index) => index + 1);
type Metric = (typeof METRICS)[number];

@Component({
    selector: 'fd-fasting-quick-check',
    imports: [
        FdUiCardFooterDirective,
        FdUiCardHeaderDirective,
        FdUiCardTitleDirective,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiIconComponent,
        FdUiEmojiPickerComponent,
    ],
    templateUrl: './fasting-quick-check.html',
    styleUrl: './fasting-quick-check.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '(keydown.escape)': 'dismiss($event)', '[attr.aria-busy]': 'saving()' },
})
export class FastingQuickCheckComponent {
    private readonly actions = inject(FASTING_CHECK_IN_ACTIONS);
    private readonly destroyRef = inject(DestroyRef);
    private readonly toast = inject(FdUiToastService);
    private readonly translate = inject(TranslateService);
    private readonly language = injectCurrentLanguage();

    public readonly session = input.required<FastingSession>();
    public readonly closePanel = output();
    public readonly refresh = output();

    private readonly closeButton = viewChild.required<FdUiButtonComponent>('closeButton');
    private readonly draft = signal<Partial<Record<Metric, number>>>({});
    private original?: { id: FastingSession['id']; count: number };
    private finished = false;

    protected readonly saving = signal(false);
    protected readonly failed = signal(false);
    protected readonly ratings = computed<FastingRatings | null>(() => {
        const { HUNGER: hungerLevel, ENERGY: energyLevel, MOOD: moodLevel } = this.draft();
        return hungerLevel !== undefined && energyLevel !== undefined && moodLevel !== undefined
            ? { hungerLevel, energyLevel, moodLevel }
            : null;
    });
    protected readonly rows = computed(() => {
        this.language();
        const draft = this.draft();
        const disabled = this.saving();
        return METRICS.map(metric => {
            const key = `FASTING.CHECK_IN.${metric}`;
            const selected = draft[metric] ?? null;
            const options = LEVELS.map(value => {
                const hint = this.translate.instant(`${key}_LEVEL_${value}`);
                return { value, emoji: String(value), ariaLabel: `${value} — ${hint}`, hint, disabled };
            });
            const caption = selected === null ? options[0]?.ariaLabel : options.find(option => option.value === selected)?.hint;
            return { metric, key, selected, options, caption };
        });
    });

    public constructor() {
        afterNextRender(() => {
            this.closeButton().focus();
        });
        effect(() => {
            const session = this.session();
            this.original ??= { id: session.id, count: session.checkIns.length };
            if (!this.saving() && !this.isCurrent()) {
                this.finish(false);
            }
        });
    }

    protected select(metric: Metric, value: number): void {
        if (!this.saving()) {
            this.failed.set(false);
            this.draft.update(draft => ({ ...draft, [metric]: value }));
        }
    }

    protected dismiss(event?: Event): void {
        event?.stopPropagation();
        if (!this.saving()) {
            this.closePanel.emit();
        }
    }

    protected save(): void {
        const ratings = this.ratings();
        if (ratings === null || this.saving() || this.finished) {
            return;
        }
        if (this.original === undefined || !this.isCurrent()) {
            this.finish(false);
            return;
        }
        this.failed.set(false);
        const request = this.actions.save(ratings, this.original.id, this.original.count);
        runTrackedRequest(this.destroyRef, this.saving, request, {
            next: () => {
                this.finish(true);
            },
            error: (error: unknown) => {
                if (isConflict(error) || !this.isCurrent()) {
                    this.finish(false);
                } else {
                    this.failed.set(true);
                }
            },
        });
    }

    private isCurrent(): boolean {
        const session = this.session();
        return (
            session.endedAtUtc === null &&
            session.status === 'Active' &&
            session.id === this.original?.id &&
            session.checkIns.length === this.original.count
        );
    }

    private finish(saved: boolean): void {
        if (this.finished) {
            return;
        }
        this.finished = true;
        if (saved) {
            this.toast.success(this.translate.instant('FASTING.CHECK_IN.SAVED_TOAST'));
        } else {
            this.toast.error(this.translate.instant('FASTING.SESSION_CHANGED'));
        }
        this.closePanel.emit();
        this.refresh.emit();
    }
}

function isConflict(error: unknown): boolean {
    if (error instanceof HttpErrorResponse && error.status === HTTP_STATUS.Conflict) {
        return true;
    }
    const code = getStringProperty(getRecordProperty(error, 'error'), 'error');
    return code === 'Fasting.SessionChanged' || code === 'Fasting.NoActiveSession' || code === 'Concurrency.Conflict';
}
