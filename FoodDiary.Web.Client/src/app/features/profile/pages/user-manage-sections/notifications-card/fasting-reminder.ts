import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, output, signal } from '@angular/core';
import { disabled, form, FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';

import type { FastingReminderPreset } from '../../../../../shared/lib/fasting-reminder-presets';
import { MAX_FASTING_REMINDER_HOURS } from '../../../lib/user-manage.config';

export type FastingReminderHoursChange = {
    value: string | number;
    field: 'first' | 'followUp';
};

type Timing = { first: number | null; followUp: number | null };

function validHours(value: number | null): boolean {
    return value !== null && Number.isInteger(value) && value > 0 && value <= MAX_FASTING_REMINDER_HOURS;
}

@Component({
    selector: 'fd-fasting-reminder',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiIconComponent, FdUiInputComponent, FormField],
    templateUrl: './fasting-reminder.html',
    styleUrl: './fasting-reminder.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FastingReminderComponent {
    public readonly first = input.required<number>();
    public readonly followUp = input.required<number>();
    public readonly presets = input.required<readonly FastingReminderPreset[]>();
    public readonly disabled = input.required<boolean>();
    public readonly savedVersion = input.required<number>();

    public readonly applyPreset = output<FastingReminderPreset>();
    public readonly changeHours = output<FastingReminderHoursChange>();
    public readonly saveHours = output();

    private readonly draft = signal<Timing>({ first: null, followUp: null });
    protected readonly maxHours = MAX_FASTING_REMINDER_HOURS;
    protected readonly editing = linkedSignal({ source: this.savedVersion, computation: () => false });
    // Legacy schedules can be unordered or repeated. Match FastingReminderSchedule.DueHours.
    protected readonly due = computed(() => {
        const first = Math.min(this.first(), this.followUp());
        const last = Math.max(this.first(), this.followUp());
        return { first, followUp: last === first ? null : last };
    });
    protected readonly fields = form(this.draft, path => {
        disabled(path, { when: () => this.disabled() });
    });
    protected readonly activePreset = computed(() => {
        const { first, followUp } = this.draft();
        return this.presets().find(preset => preset.firstReminderHours === first && preset.followUpReminderHours === followUp);
    });
    protected readonly errorKey = computed(() => {
        const { first, followUp } = this.draft();
        if (first === null || followUp === null || !validHours(first) || !validHours(followUp)) {
            return 'USER_MANAGE.NOTIFICATIONS_FASTING_REMINDER_INPUT_ERROR';
        }
        return followUp <= first ? 'USER_MANAGE.NOTIFICATIONS_FASTING_REMINDER_ERROR' : null;
    });
    protected readonly unchanged = computed(() => this.first() === this.draft().first && this.followUp() === this.draft().followUp);
    protected readonly saveDisabled = computed(() => this.disabled() || this.errorKey() !== null || this.unchanged());
    protected readonly reason = computed(() =>
        this.disabled() ? 'DISABLED_HINTS.OPERATION_BUSY' : (this.errorKey() ?? 'USER_MANAGE.NOTIFICATIONS_CHANGE_HINT'),
    );

    protected edit(): void {
        this.draft.set(this.due());
        this.editing.set(true);
    }

    protected select(preset: FastingReminderPreset): void {
        this.draft.set({ first: preset.firstReminderHours, followUp: preset.followUpReminderHours });
    }

    protected save(): void {
        const { first, followUp } = this.draft();
        if (first === null || followUp === null || this.saveDisabled()) {
            return;
        }
        const preset = this.activePreset();
        if (preset !== undefined) {
            this.applyPreset.emit(preset);
        } else {
            this.changeHours.emit({ field: 'first', value: first });
            this.changeHours.emit({ field: 'followUp', value: followUp });
        }
        this.saveHours.emit();
    }
}
