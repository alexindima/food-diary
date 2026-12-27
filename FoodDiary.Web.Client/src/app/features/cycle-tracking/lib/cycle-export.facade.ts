import { afterNextRender, computed, DestroyRef, inject, Injectable, Injector, linkedSignal, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { form, maxLength, pattern, required } from '@angular/forms/signals';
import { Router } from '@angular/router';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { catchError, finalize, ignoreElements, interval, map, type Observable, startWith, Subject, switchMap, takeWhile, tap } from 'rxjs';

import { ExportService } from '../../../shared/api/export.service';
import { MS_PER_SECOND } from '../../../shared/lib/time.constants';
import { UserFacade } from '../../../shared/lib/user.facade';
import type { CycleExportCodeRequest } from '../../../shared/models/export.models';
import { cycleExportCodeError, cycleExportDates, type CycleExportDialogData, type CycleExportSelection } from './cycle-export.workflow';
import { cycleExportRangeError } from './cycle-export-range';

const CODE_LENGTH = 6;
type Channel = CycleExportCodeRequest['channel'];
type Challenge = { request: CycleExportCodeRequest; challengeId: string; expiresAt: number };

@Injectable()
export class CycleExportFacade {
    public readonly data = inject<CycleExportDialogData>(FD_UI_DIALOG_DATA);
    private readonly dialog = inject<FdUiDialogRef<unknown, CycleExportSelection | null>>(FdUiDialogRef);
    private readonly exports = inject(ExportService);
    private readonly user = inject(UserFacade).user;
    private readonly router = inject(Router);
    private readonly destroyRef = inject(DestroyRef);
    private readonly injector = inject(Injector);

    public readonly model = signal({ dateFrom: this.data.dateFrom, dateTo: this.data.dateTo, currentPassword: '' });
    public readonly password = computed(() => this.data.sensitive && this.user()?.hasPassword === true);
    private readonly email = computed(() => this.user()?.isEmailConfirmed === true && Boolean(this.user()?.email?.trim()));
    private readonly telegram = computed(() => this.user()?.hasTelegramIdentity === true);
    public readonly chooseChannel = computed(() => this.email() && this.telegram());
    public readonly channel = linkedSignal<Channel>(() => (this.telegram() && !this.email() ? 'telegram' : 'email'));
    public readonly useCode = computed(
        () => this.data.sensitive && this.user()?.hasPassword === false && (this.email() || this.telegram()),
    );
    public readonly blocked = computed(() => this.data.sensitive && !this.password() && !this.useCode());
    public readonly exportForm = form(this.model, path => {
        required(path.dateFrom);
        required(path.dateTo);
        required(path.currentPassword, { when: () => this.password() });
    });
    public readonly rangeError = computed(() => cycleExportRangeError(this.model(), this.data.today));
    private readonly attempted = signal(false);
    public readonly passwordError = computed(() =>
        this.attempted() && this.exportForm.currentPassword().invalid() ? 'FORM_ERRORS.REQUIRED' : null,
    );

    private readonly countdown = new Subject<number>();
    private readonly now = toSignal(
        this.countdown.pipe(
            switchMap(until =>
                interval(MS_PER_SECOND).pipe(
                    startWith(0),
                    map(() => Date.now()),
                    takeWhile(now => now < until, true),
                ),
            ),
        ),
        { initialValue: 0 },
    );
    private readonly resendAt = signal(0);
    public readonly resendSeconds = computed(() => Math.max(0, Math.ceil((this.resendAt() - this.now()) / MS_PER_SECOND)));
    public readonly pending = signal(false);
    // A code is valid only for the exact range, channel and account that requested it.
    private readonly target = computed(() => {
        const { dateFrom, dateTo } = this.model();
        return { dateFrom, dateTo, channel: this.channel(), owner: this.user()?.id, enabled: this.useCode() };
    });
    public readonly challenge = linkedSignal({ source: this.target, computation: (): Challenge | null => null });
    public readonly expired = computed(() => (this.challenge()?.expiresAt ?? Infinity) <= this.now());
    public readonly awaitingCode = computed(() => this.challenge() !== null && !this.expired());
    public readonly waiting = computed(() => this.useCode() && !this.awaitingCode() && this.resendSeconds() > 0);
    private readonly codeModel = linkedSignal({ source: this.challenge, computation: () => ({ confirmationCode: '' }) });
    public readonly codeForm = form(this.codeModel, path => {
        required(path.confirmationCode);
        maxLength(path.confirmationCode, CODE_LENGTH);
        pattern(path.confirmationCode, /^\d{6}$/);
    });
    private readonly failure = linkedSignal({ source: () => [this.target(), this.codeModel()], computation: (): string | null => null });
    public readonly reconnect = computed(() => this.failure() === 'CYCLE_TRACKING.EXPORT_CODE_UNAVAILABLE');
    public readonly error = computed(() => {
        if (this.reconnect() && this.channel() === 'telegram') {
            return 'CYCLE_TRACKING.EXPORT_TELEGRAM_UNAVAILABLE';
        }
        return this.failure() ?? (this.expired() ? 'CYCLE_TRACKING.EXPORT_CODE_EXPIRED' : null);
    });
    public readonly hint = computed(() => {
        if (this.awaitingCode()) {
            return this.channel() === 'email' ? 'CYCLE_TRACKING.EXPORT_CODE_SENT_EMAIL' : 'CYCLE_TRACKING.EXPORT_CODE_SENT_TELEGRAM';
        }
        return this.channel() === 'email' ? 'CYCLE_TRACKING.EXPORT_CODE_EMAIL' : 'CYCLE_TRACKING.EXPORT_CODE_TELEGRAM';
    });
    public readonly action = computed(() => {
        if (this.blocked()) {
            return 'USER_MANAGE.SECURITY_SECTION';
        }
        if (this.useCode() && !this.awaitingCode()) {
            return this.waiting() ? 'CYCLE_TRACKING.EXPORT_CODE_WAIT' : 'CYCLE_TRACKING.EXPORT_CODE_SEND';
        }
        return this.data.sensitive ? 'CYCLE_TRACKING.SENSITIVE_EXPORT_CONFIRM' : 'CYCLE_TRACKING.EXPORT_CYCLE';
    });

    public submit(event: Event): void {
        event.preventDefault();
        if (this.pending() || !this.data.canExport()) {
            return;
        }
        if (this.blocked()) {
            this.openSecurity();
            return;
        }
        this.attempted.set(true);
        this.exportForm().markAsTouched();
        if (this.exportForm().invalid() || this.rangeError() !== null) {
            return;
        }
        if (this.useCode()) {
            const active = this.challenge();
            if (active === null || this.expired()) {
                this.sendCode();
            } else {
                this.download(active);
            }
            return;
        }
        const { dateFrom, dateTo, currentPassword } = this.model();
        this.dialog.close(this.password() ? { dateFrom, dateTo, currentPassword } : { dateFrom, dateTo });
    }

    public cancel(): void {
        this.dialog.close(null);
    }

    public openSecurity(): void {
        this.cancel();
        void this.router.navigate(['/profile'], { queryParams: { section: 'security' } });
    }

    public sendCode(): void {
        if (this.pending() || !this.useCode() || this.resendSeconds() > 0 || this.rangeError() !== null || !this.data.canExport()) {
            return;
        }
        const target = this.target();
        const request = { ...cycleExportDates(target), channel: target.channel };
        // The server starts the lifetime before waiting for the delivery provider.
        const requestedAt = Date.now();
        this.run(this.exports.requestCycleExportCode(request), true, response => {
            const now = Date.now();
            const expiresAt = requestedAt + response.expiresInSeconds * MS_PER_SECOND;
            this.resendAt.set(now + response.resendAfterSeconds * MS_PER_SECOND);
            this.countdown.next(Math.max(expiresAt, this.resendAt()));
            if (target === this.target()) {
                this.challenge.set({ request, challengeId: response.challengeId, expiresAt });
                if (expiresAt <= now) {
                    return;
                }
                afterNextRender(
                    () => {
                        this.codeForm.confirmationCode().focusBoundControl();
                    },
                    { injector: this.injector },
                );
            }
        });
    }

    private download(active: Challenge): void {
        if (active.expiresAt <= Date.now()) {
            this.failure.set('CYCLE_TRACKING.EXPORT_CODE_EXPIRED');
            return;
        }
        if (this.codeForm().invalid()) {
            this.failure.set('CYCLE_TRACKING.EXPORT_CODE_FORMAT');
            this.codeForm.confirmationCode().focusBoundControl();
            return;
        }
        const { confirmationCode } = this.codeModel();
        const request = { ...active.request, challengeId: active.challengeId, confirmationCode };
        // Keep the dialog open for a corrected code. The response already contains the file.
        this.run(this.exports.exportSensitiveCycle(request), false, () => {
            this.dialog.close(null);
        });
    }

    private run<T>(request: Observable<T>, sending: boolean, success: (result: T) => void): void {
        const target = this.target();
        this.failure.set(null);
        this.pending.set(true);
        request
            .pipe(
                catchError((error: unknown) =>
                    cycleExportCodeError(error, sending).pipe(
                        tap(message => {
                            if (target === this.target()) {
                                this.failure.set(message);
                            }
                        }),
                        ignoreElements(),
                    ),
                ),
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.pending.set(false);
                }),
            )
            .subscribe(success);
    }
}
