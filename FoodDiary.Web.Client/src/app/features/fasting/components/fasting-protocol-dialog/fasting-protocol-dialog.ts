import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    type ElementRef,
    inject,
    Injector,
    type Signal,
    signal,
    viewChild,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogHeaderDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-header.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiDialogShellComponent } from 'fd-ui-kit/dialog-shell/fd-ui-dialog-shell';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import {
    MAX_CYCLIC_DAYS,
    MAX_FASTING_HOURS,
    MAX_INTERMITTENT_FAST_HOURS,
    MIN_FASTING_HOURS,
} from '../../../../shared/lib/fasting.constants';
import type { FastingMode } from '../../../../shared/models/fasting.data';
import { connectFastingDevelopmentSetup } from '../../lib/fasting-development';
import type { FastingPlanSelection } from '../../lib/fasting-plan';
import { minuteInstant } from '../../lib/fasting-time';
import { FastingModeCardsComponent } from './fasting-mode-cards';
import { customSelections, FastingPresetsComponent } from './fasting-presets';
import { scheduleFor } from './fasting-schedule';
import { FastingScheduleDialComponent } from './fasting-schedule-dial';
import { FastingScheduleSummaryComponent } from './fasting-schedule-summary';
import { MODE_LABELS } from './fasting-wizard.model';

export type FastingProtocolDialogData = {
    plan: FastingPlanSelection;
    start: Signal<Date>;
    now: Signal<Date>;
    timeZone?: Signal<string | undefined>;
    initialMode?: FastingMode;
    canEdit?: Signal<boolean>;
};

const FIELDS = {
    intermittentHours: { title: 'FASTING.WIZARD.FAST_HOURS', unit: 'FASTING.HOURS', max: MAX_INTERMITTENT_FAST_HOURS },
    extendedHours: { title: 'FASTING.WIZARD.FAST_HOURS', unit: 'FASTING.HOURS', max: MAX_FASTING_HOURS },
    fastDays: { title: 'FASTING.WIZARD.FAST_DAYS', unit: 'FASTING.DAYS', max: MAX_CYCLIC_DAYS },
    eatDays: { title: 'FASTING.WIZARD.EAT_DAYS', unit: 'FASTING.DAYS', max: MAX_CYCLIC_DAYS },
    eatWindowHours: { title: 'FASTING.WIZARD.WINDOW_LENGTH', unit: 'FASTING.HOURS', max: MAX_INTERMITTENT_FAST_HOURS },
} as const;

type PlanField = keyof typeof FIELDS;

@Component({
    selector: 'fd-fasting-protocol-dialog',
    imports: [
        FastingModeCardsComponent,
        FastingPresetsComponent,
        FastingScheduleDialComponent,
        FastingScheduleSummaryComponent,
        FdUiButtonComponent,
        FdUiDialogFooterDirective,
        FdUiDialogHeaderDirective,
        FdUiDialogShellComponent,
        FdUiIconComponent,
        TranslatePipe,
    ],
    templateUrl: './fasting-protocol-dialog.html',
    styleUrl: './fasting-protocol-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FastingProtocolDialogComponent {
    private readonly injector = inject(Injector);
    private readonly dialogRef = inject<FdUiDialogRef<FastingProtocolDialogComponent, FastingPlanSelection>>(FdUiDialogRef);
    private readonly data = inject<FastingProtocolDialogData>(FD_UI_DIALOG_DATA);
    private readonly language = injectCurrentLanguage();
    private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');

    protected readonly selectedMode = this.data.initialMode === undefined ? this.data.plan.mode : undefined;
    protected readonly editing = signal(this.data.initialMode !== undefined);
    protected readonly draft = signal<FastingPlanSelection>({ ...this.data.plan, mode: this.data.initialMode ?? this.data.plan.mode });
    protected readonly title = computed(() => (this.editing() ? MODE_LABELS[this.draft().mode] : 'FASTING.WIZARD.CHOOSE'));
    protected readonly step = computed(() => (this.editing() ? 2 : 1));
    protected readonly timeZone = computed(() => this.data.timeZone?.());
    protected readonly start = computed(() => minuteInstant(this.data.start()), { equal: sameMinute });
    private readonly now = computed(() => minuteInstant(this.data.now()), { equal: sameMinute });
    protected readonly schedule = computed(() =>
        scheduleFor(this.draft(), this.start(), this.now(), { language: this.language(), timeZone: this.timeZone() }),
    );
    protected readonly custom = signal(customSelections(this.draft()));
    protected readonly canEdit = computed(() => this.data.canEdit?.() ?? true);

    protected readonly fields = computed(() => {
        const plan = this.draft();
        const keys: PlanField[] = [];
        if (plan.mode === 'cyclic') {
            keys.push('fastDays', 'eatDays', 'eatWindowHours');
        } else if (this.custom()[plan.mode]) {
            keys.push(plan.mode === 'intermittent' ? 'intermittentHours' : 'extendedHours');
        }
        return keys.map(key => ({
            key,
            ...FIELDS[key],
            value: plan[key],
            atMin: plan[key] <= MIN_FASTING_HOURS,
            atMax: plan[key] >= FIELDS[key].max,
        }));
    });

    public constructor() {
        const baseline = this.draft();
        const editing = this.editing();
        const preview = (plan: FastingPlanSelection, showEditor: boolean): void => {
            this.draft.set(plan);
            this.custom.set(customSelections(plan));
            this.showStep(showEditor);
        };
        connectFastingDevelopmentSetup({
            draft: this.draft,
            canEdit: this.canEdit,
            preview: plan => {
                preview(plan, true);
            },
            reset: () => {
                preview(baseline, editing);
            },
        });
    }

    protected choose(mode: FastingMode): void {
        this.draft.update(plan => ({ ...plan, mode }));
        this.showStep(true);
    }

    protected back(): void {
        this.showStep(false);
    }

    protected selectPreset(hours?: number): void {
        const { mode } = this.draft();
        if (mode === 'cyclic') {
            return;
        }
        this.custom.update(state => ({ ...state, [mode]: hours === undefined }));
        if (hours !== undefined) {
            const field = mode === 'intermittent' ? 'intermittentHours' : 'extendedHours';
            this.draft.update(plan => ({ ...plan, [field]: hours }));
        }
    }

    protected adjust(field: PlanField, step: 1 | -1): void {
        this.draft.update(plan => ({ ...plan, [field]: Math.max(MIN_FASTING_HOURS, Math.min(FIELDS[field].max, plan[field] + step)) }));
    }

    protected save(): void {
        if (this.canEdit()) {
            this.dialogRef.close(this.draft());
        }
    }

    protected cancel(): void {
        this.dialogRef.close();
    }

    private showStep(editing: boolean): void {
        this.editing.set(editing);
        afterNextRender(
            () => {
                this.heading().nativeElement.focus();
            },
            { injector: this.injector },
        );
    }
}

function sameMinute(left: Date, right: Date): boolean {
    return left.getTime() === right.getTime();
}
