import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import { disabled, form, FormField, required } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiSelectComponent } from 'fd-ui-kit/select/fd-ui-select';
import { FdUiSwitchComponent } from 'fd-ui-kit/switch/fd-ui-switch';
import { FdUiTimeInputComponent } from 'fd-ui-kit/time-input/fd-ui-time-input';

import { MINUTES_PER_HOUR, MS_PER_DAY } from '../../../../../shared/lib/time.constants';
import type { PersonalReminderChange } from '../../../../../shared/models/notification.data';
import { CurrentLocalDayService } from '../../../../../shared/platform/current-local-day.service';
import { timeZoneOption } from '../../../../../shared/ui/time-zone-picker/time-zone-options';

const MONDAY_UTC = Date.parse('2024-01-01T00:00:00Z');
const DAYS_PER_WEEK = 7;
const DIGITS = 2;
const daily = {
    icon: 'menu_book',
    title: 'USER_MANAGE.NOTIFICATIONS_MEAL_TITLE',
    hint: 'USER_MANAGE.NOTIFICATIONS_MEAL_HINT',
    reason: 'USER_MANAGE.NOTIFICATIONS_MEAL_REASON',
    sample: 'USER_MANAGE.NOTIFICATIONS_MEAL_SAMPLE',
    frequency: 'USER_MANAGE.NOTIFICATIONS_DAILY',
};
const weekly = {
    icon: 'monitor_weight',
    title: 'USER_MANAGE.NOTIFICATIONS_WEIGHT_TITLE',
    hint: 'USER_MANAGE.NOTIFICATIONS_WEIGHT_HINT',
    reason: 'USER_MANAGE.NOTIFICATIONS_WEIGHT_REASON',
    sample: 'USER_MANAGE.NOTIFICATIONS_WEIGHT_SAMPLE',
    frequency: 'USER_MANAGE.NOTIFICATIONS_WEEKLY',
};

function displayTime(minutes: number): string {
    const hours = Math.floor(minutes / MINUTES_PER_HOUR);
    return `${String(hours).padStart(DIGITS, '0')}:${String(minutes % MINUTES_PER_HOUR).padStart(DIGITS, '0')}`;
}

@Component({
    selector: 'fd-personal-reminder',
    imports: [
        TranslatePipe,
        FdUiButtonComponent,
        FdUiIconComponent,
        FdUiSelectComponent,
        FdUiSwitchComponent,
        FdUiTimeInputComponent,
        FormField,
    ],
    templateUrl: './personal-reminder.html',
    styleUrls: ['./notification-rows.scss', './personal-reminder.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PersonalReminderComponent {
    private readonly translate = inject(TranslateService);
    private readonly today = inject(CurrentLocalDayService).today;

    public readonly kind = input.required<'meal' | 'weight'>();
    public readonly enabled = input.required<boolean>();
    public readonly minuteOfDay = input.required<number>();
    public readonly isoDayOfWeek = input(DAYS_PER_WEEK);
    public readonly timeZoneId = input.required<string | null>();
    public readonly withPush = input.required<boolean>();
    public readonly disabled = input.required<boolean>();
    public readonly saveReminder = output<PersonalReminderChange>();

    private readonly locale = computed(() => this.translate.currentLang() ?? 'en');
    private readonly saved = computed(() => ({
        enabled: this.enabled(),
        time: displayTime(this.minuteOfDay()),
        day: this.isoDayOfWeek(),
    }));
    private readonly draft = signal<{ time: string | null; day: number | null }>({ time: null, day: null });

    // Only a change in the saved schedule closes this editor. Failed or unrelated writes retain the user's draft.
    protected readonly editing = linkedSignal({ source: this.saved, computation: () => false });
    protected readonly editorId = computed(() => (this.editing() ? `profile-${this.kind()}-reminder` : null));
    protected readonly fields = form(this.draft, path => {
        disabled(path, { when: () => this.disabled() });
        required(path.time);
        required(path.day);
    });
    protected readonly weekly = computed(() => this.kind() === 'weight');
    protected readonly labels = computed(() => (this.weekly() ? weekly : daily));
    protected readonly days = computed(() => {
        const format = new Intl.DateTimeFormat(this.locale(), { weekday: 'long', timeZone: 'UTC' });
        return Array.from({ length: DAYS_PER_WEEK }, (_, index) => {
            const name = format.format(MONDAY_UTC + index * MS_PER_DAY);
            return { value: index + 1, label: name.charAt(0).toLocaleUpperCase(this.locale()) + name.slice(1) };
        });
    });
    protected readonly time = computed(() => this.saved().time);
    protected readonly dayLabel = computed(() =>
        this.weekly() ? this.days().find(option => option.value === this.isoDayOfWeek())?.label : null,
    );
    protected readonly zone = computed(() => {
        const zone = timeZoneOption(this.timeZoneId() ?? 'UTC', this.locale(), this.today());
        return zone === null || zone.id === 'UTC' ? 'UTC' : `${zone.city} · ${zone.offset}`;
    });
    protected readonly preview = computed(() =>
        this.withPush() ? 'USER_MANAGE.NOTIFICATIONS_PREVIEW_PUSH' : 'USER_MANAGE.NOTIFICATIONS_PREVIEW_IN_APP',
    );
    protected readonly action = computed(() => (this.enabled() ? 'COMMON.SAVE' : 'USER_MANAGE.NOTIFICATIONS_PERSONAL_ENABLE'));
    protected readonly canSubmit = computed(() => {
        const { time, day } = this.draft();
        return !this.disabled() && !this.fields().invalid() && (!this.enabled() || time !== this.saved().time || day !== this.saved().day);
    });

    protected toggleEditor(): void {
        if (this.disabled()) {
            return;
        }
        if (this.editing()) {
            this.editing.set(false);
        } else {
            this.draft.set({ time: this.saved().time, day: this.saved().day });
            this.editing.set(true);
        }
    }

    protected turnOff(): void {
        if (this.enabled() && !this.disabled()) {
            this.submit(false, this.minuteOfDay(), this.isoDayOfWeek());
        }
    }

    protected save(): void {
        const { time, day } = this.draft();
        if (time === null || day === null || !this.canSubmit() || !/^([01]\d|2[0-3]):[0-5]\d$/u.test(time)) {
            return;
        }
        const [hour = 0, minute = 0] = time.split(':').map(Number);
        this.submit(true, hour * MINUTES_PER_HOUR + minute, day);
    }

    private submit(enabled: boolean, minuteOfDay: number, day: number): void {
        this.saveReminder.emit(
            this.weekly()
                ? { weightReminderEnabled: enabled, weightReminderMinuteOfDay: minuteOfDay, weightReminderIsoDayOfWeek: day }
                : { mealReminderEnabled: enabled, mealReminderMinuteOfDay: minuteOfDay },
        );
    }
}
