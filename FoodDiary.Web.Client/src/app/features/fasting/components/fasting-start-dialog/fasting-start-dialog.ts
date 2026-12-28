import { ChangeDetectionStrategy, Component, computed, inject, type Signal, signal } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiDialogShellComponent } from 'fd-ui-kit/dialog-shell/fd-ui-dialog-shell';
import { FdUiTimeInputComponent } from 'fd-ui-kit/time-input/fd-ui-time-input';

import { MS_PER_HOUR, MS_PER_MINUTE } from '../../../../shared/lib/time.constants';
import { fastingDateTime, fastingDayKey, fastingTime, minuteInstant, resolveFastingStart } from '../../lib/fasting-time';

export type FastingStartDialogData = {
    now: Signal<Date>;
    initial: Date;
    timeZone?: string;
    hours: number;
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
    protected readonly yesterday = signal(this.isYesterday(this.data.initial));
    protected readonly time = signal<string | null>(fastingTime(this.data.initial, this.data.timeZone));
    private readonly exact = signal<Date | null>(minuteInstant(this.data.initial));
    protected readonly start = computed(
        () => this.exact() ?? resolveFastingStart(this.data.now(), this.yesterday(), this.time(), this.data.timeZone),
    );
    protected readonly issue = computed(() => {
        const start = this.start();
        if (start === null || start > this.data.now()) {
            return 'FASTING.PLAN.INVALID_TIME';
        }
        const end = this.data.previousEnd;
        return typeof end === 'string' && start.getTime() < Date.parse(end) ? 'FASTING.PLAN.OVERLAP' : null;
    });
    protected readonly end = computed(() => {
        const start = this.start();
        return start !== null
            ? fastingDateTime(
                  new Date(start.getTime() + this.data.hours * MS_PER_HOUR),
                  this.data.now(),
                  this.translate.currentLang() ?? 'en',
                  this.data.timeZone,
              )
            : '';
    });
    protected pick(minutes: number): void {
        const instant = minuteInstant(new Date(this.data.now().getTime() - minutes * MS_PER_MINUTE));
        this.exact.set(instant);
        this.yesterday.set(this.isYesterday(instant));
        this.time.set(fastingTime(instant, this.data.timeZone));
    }
    protected edit(yesterday: boolean, time: string | null): void {
        this.exact.set(null);
        this.yesterday.set(yesterday);
        this.time.set(time);
    }
    protected finish(value?: Date | null): void {
        this.dialog.close(value);
    }
    private isYesterday(date: Date): boolean {
        return fastingDayKey(date, this.data.timeZone) !== fastingDayKey(this.data.now(), this.data.timeZone);
    }
}
