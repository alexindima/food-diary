import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, type Signal, signal } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiDialogShellComponent } from 'fd-ui-kit/dialog-shell/fd-ui-dialog-shell';
import { FdUiTimeInputComponent } from 'fd-ui-kit/time-input/fd-ui-time-input';

import { MS_PER_HOUR, MS_PER_MINUTE } from '../../../../shared/lib/time.constants';
import {
    fastingDateTime,
    fastingDayKey,
    fastingStartDayKey,
    fastingStartIssue,
    fastingTime,
    minuteInstant,
    resolveFastingStart,
} from '../../lib/fasting-time';

export type FastingStartDialogData = {
    now: Signal<Date>;
    initial: Date;
    timeZone?: string;
    hours: number;
    firstDay: boolean;
    previousEnd?: string | null;
};

const HALF_HOUR = 30;
const HOUR = 60;
const TWO_HOURS = 120;
const QUICK_START_MINUTES = [HALF_HOUR, HOUR, TWO_HOURS] as const;

@Component({
    selector: 'fd-fasting-start-dialog',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiDialogShellComponent, FdUiDialogFooterDirective, FdUiTimeInputComponent],
    templateUrl: './fasting-start-dialog.html',
    styleUrl: './fasting-start-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FastingStartDialogComponent {
    private readonly data = inject<FastingStartDialogData>(FD_UI_DIALOG_DATA);
    private readonly dialog = inject<FdUiDialogRef<FastingStartDialogComponent, Date | null>>(FdUiDialogRef);
    private readonly translate = inject(TranslateService);
    protected readonly choices = QUICK_START_MINUTES;
    protected readonly endLabel = this.data.firstDay ? 'FASTING.PLAN.FIRST_DAY_END' : 'FASTING.REDESIGN.END';
    private readonly now = linkedSignal(this.data.now);
    // Keep the chosen date fixed even if the profile clock crosses midnight while editing.
    private readonly selectedDay = signal(fastingDayKey(this.data.initial, this.data.timeZone));
    protected readonly yesterday = computed(() => {
        const day = this.selectedDay();
        if (day === fastingStartDayKey(this.now(), false, this.data.timeZone)) {
            return false;
        }
        return day === fastingStartDayKey(this.now(), true, this.data.timeZone) ? true : null;
    });
    protected readonly time = signal<string | null>(fastingTime(this.data.initial, this.data.timeZone));
    private readonly exact = signal<Date | null>(minuteInstant(this.data.initial));
    private readonly start = computed(() => {
        const yesterday = this.yesterday();
        return yesterday === null ? null : (this.exact() ?? resolveFastingStart(this.now(), yesterday, this.time(), this.data.timeZone));
    });
    protected readonly issue = computed(() => fastingStartIssue(this.start(), this.now(), this.data.timeZone, this.data.previousEnd));
    protected readonly end = computed(() => {
        const start = this.start();
        return start !== null
            ? fastingDateTime(
                  new Date(start.getTime() + this.data.hours * MS_PER_HOUR),
                  this.now(),
                  this.translate.currentLang() ?? 'en',
                  this.data.timeZone,
              )
            : '';
    });

    public constructor() {
        this.now.set(new Date());
    }

    protected pick(minutes: number): void {
        const now = new Date();
        this.now.set(now);
        const instant = minuteInstant(new Date(now.getTime() - minutes * MS_PER_MINUTE));
        this.exact.set(instant);
        this.selectedDay.set(fastingDayKey(instant, this.data.timeZone));
        this.time.set(fastingTime(instant, this.data.timeZone));
    }

    protected selectDay(yesterday: boolean): void {
        const now = new Date();
        this.now.set(now);
        this.selectedDay.set(fastingStartDayKey(now, yesterday, this.data.timeZone));
        this.exact.set(null);
    }

    protected editTime(time: string | null): void {
        this.now.set(new Date());
        this.exact.set(null);
        this.time.set(time);
    }

    protected apply(): void {
        // The page clock updates once a minute when idle and can be paused by the browser.
        this.now.set(new Date());
        const start = this.start();
        if (start !== null && this.issue() === null) {
            this.dialog.close(start);
        }
    }

    protected finish(value?: null): void {
        this.dialog.close(value);
    }
}
