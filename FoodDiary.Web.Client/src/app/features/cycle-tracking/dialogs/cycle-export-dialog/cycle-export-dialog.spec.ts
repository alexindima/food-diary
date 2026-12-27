import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { of, Subject, throwError } from 'rxjs';
import { afterEach, assert, describe, expect, it, type Mock, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { ExportService } from '../../../../shared/api/export.service';
import { MS_PER_SECOND } from '../../../../shared/lib/time.constants';
import { UserFacade } from '../../../../shared/lib/user.facade';
import type { CycleExportChallenge } from '../../../../shared/models/export.models';
import { CycleExportFacade } from '../../lib/cycle-export.facade';
import type { CycleExportDialogData } from '../../lib/cycle-export.workflow';
import { CycleExportDialogComponent } from './cycle-export-dialog';

const dates = { dateFrom: '2025-10-01', dateTo: '2026-10-02' };
const challenge = { challengeId: 'e9ca8488-e296-403e-9b64-dab14ff33936', expiresInSeconds: 300, resendAfterSeconds: 60 };
const emailRequest = { ...dates, channel: 'email', timeZoneOffsetMinutes: -new Date().getTimezoneOffset() };
const owner = { hasPassword: false, isEmailConfirmed: true, email: 'owner@example.test', hasTelegramIdentity: false };

function setup(
    data: Partial<CycleExportDialogData> = {},
    user: Partial<typeof owner> | null = owner,
): {
    fixture: ComponentFixture<CycleExportDialogComponent>;
    root: HTMLElement;
    flow: CycleExportFacade;
    close: Mock;
    requestCode: Mock<ExportService['requestCycleExportCode']>;
    download: Mock<ExportService['exportSensitiveCycle']>;
} {
    const close = vi.fn();
    const requestCode = vi.fn<ExportService['requestCycleExportCode']>().mockReturnValue(of(challenge));
    const download = vi.fn<ExportService['exportSensitiveCycle']>().mockReturnValue(of(undefined));
    TestBed.configureTestingModule({
        imports: [CycleExportDialogComponent],
        providers: [
            provideTranslateTesting(),
            provideRouter([]),
            { provide: UserFacade, useValue: { user: signal(user) } },
            { provide: ExportService, useValue: { requestCycleExportCode: requestCode, exportSensitiveCycle: download } },
            { provide: FdUiDialogRef, useValue: { close } },
            {
                provide: FD_UI_DIALOG_DATA,
                useValue: { sensitive: true, today: '2026-10-02', ...dates, canExport: (): boolean => true, ...data },
            },
        ],
    });
    const fixture = TestBed.createComponent(CycleExportDialogComponent);
    const root: unknown = fixture.nativeElement;
    assert.instanceOf(root, HTMLElement);
    const flow = fixture.debugElement.injector.get(CycleExportFacade);
    fixture.detectChanges();
    return { fixture, root, flow, close, requestCode, download };
}

function submit(fixture: ComponentFixture<CycleExportDialogComponent>): void {
    fixture.detectChanges();
    const element: unknown = fixture.nativeElement;
    assert.instanceOf(element, HTMLElement);
    const button = element.querySelector('button[type="submit"]');
    assert.instanceOf(button, HTMLButtonElement);
    button.click();
    fixture.detectChanges();
}

afterEach(() => {
    vi.useRealTimers();
});

describe('CycleExportDialogComponent', () => {
    it('returns the chosen standard range without a user or any additional confirmation', () => {
        const { fixture, close, requestCode, root } = setup({ sensitive: false }, null);
        submit(fixture);
        expect(close).toHaveBeenCalledExactlyOnceWith(dates);
        expect(root.querySelector('input[type="password"]')).toBeNull();
        expect(requestCode).not.toHaveBeenCalled();
    });

    it.each([
        { user: { ...owner, isEmailConfirmed: false } },
        { user: { ...owner, email: '' } },
        { user: { hasTelegramIdentity: true } },
        { user: null },
    ])('fails closed when the account or a trusted channel is unavailable ($user)', ({ user }) => {
        const { fixture, root, close, requestCode, download } = setup({}, user);
        const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        expect(root.querySelector('input[type="password"]')).toBeNull();
        expect(root.textContent).toContain('CYCLE_TRACKING.EXPORT_CODE_SETUP');
        submit(fixture);
        expect(close).toHaveBeenCalledExactlyOnceWith(null);
        expect(navigate).toHaveBeenCalledExactlyOnceWith(['/profile'], { queryParams: { section: 'security' } });
        expect(requestCode).not.toHaveBeenCalled();
        expect(download).not.toHaveBeenCalled();
    });

    it('keeps an overlong history open and does not send a code', () => {
        const { fixture, close, requestCode, root } = setup({ dateFrom: '2025-09-30' });
        submit(fixture);
        expect(close).not.toHaveBeenCalled();
        expect(requestCode).not.toHaveBeenCalled();
        expect(root.textContent).toContain('CYCLE_TRACKING.EXPORT_RANGE_TOO_LONG');
    });

    it('requires a password when one exists, even for an account with two channels', () => {
        const { fixture, close, flow, root, requestCode } = setup({}, { ...owner, hasPassword: true, hasTelegramIdentity: true });
        submit(fixture);
        expect(close).not.toHaveBeenCalled();
        expect(root.querySelector('input[type="password"]')).toBeInstanceOf(HTMLInputElement);
        expect(root.querySelector('fd-cycle-export-code-fields')).toBeNull();
        flow.exportForm.currentPassword().value.set('test-password');
        submit(fixture);
        expect(close).toHaveBeenCalledExactlyOnceWith({ ...dates, currentPassword: 'test-password' });
        expect(requestCode).not.toHaveBeenCalled();
    });
});

describe('Cycle export code entry', () => {
    it('sends once, requires six digits and allows correcting a rejected code without resending', async () => {
        const { fixture, close, flow, root, requestCode, download } = setup();
        const pending = new Subject<CycleExportChallenge>();
        requestCode.mockReturnValueOnce(pending);
        expect(requestCode).not.toHaveBeenCalled();
        expect(root.textContent).toContain('CYCLE_TRACKING.EXPORT_RANGE_HINT');
        expect(root.textContent).toContain('CYCLE_TRACKING.SENSITIVE_EXPORT_WARNING');
        expect(root.querySelector('fd-ui-segmented-toggle')).toBeNull();
        submit(fixture);
        flow.submit(new Event('submit'));
        expect(requestCode).toHaveBeenCalledExactlyOnceWith(emailRequest);
        pending.next(challenge);
        pending.complete();
        fixture.detectChanges();
        expect(root.textContent).toContain('CYCLE_TRACKING.EXPORT_CODE_PRIVATE');
        expect(root.textContent).not.toContain('CYCLE_TRACKING.EXPORT_RANGE_HINT');
        expect(root.textContent).not.toContain('CYCLE_TRACKING.SENSITIVE_EXPORT_WARNING');
        expect(root.querySelectorAll('fd-ui-date-input')).toHaveLength(2);
        const input = root.querySelector('input[autocomplete="one-time-code"]');
        assert.instanceOf(input, HTMLInputElement);
        expect(input.inputMode).toBe('numeric');
        flow.codeForm.confirmationCode().value.set('00123a');
        submit(fixture);
        expect(download).not.toHaveBeenCalled();
        expect(root.textContent).toContain('CYCLE_TRACKING.EXPORT_CODE_FORMAT');
        const error = new Blob([JSON.stringify({ error: 'CycleExport.InvalidCode' })], { type: 'application/json' });
        download.mockReturnValueOnce(throwError(() => ({ error })));
        flow.codeForm.confirmationCode().value.set('000000');
        submit(fixture);
        await vi.waitFor(() => {
            expect(flow.error()).toBe('CYCLE_TRACKING.EXPORT_CODE_INVALID');
        });
        expect(close).not.toHaveBeenCalled();
        flow.codeForm.confirmationCode().value.set('012345');
        expect(flow.error()).toBeNull();
        submit(fixture);
        expect(download).toHaveBeenLastCalledWith({ ...emailRequest, challengeId: challenge.challengeId, confirmationCode: '012345' });
        expect(close).toHaveBeenCalledExactlyOnceWith(null);
        expect(requestCode).toHaveBeenCalledOnce();
    });

    it.each([
        { name: 'network error', error: { status: 0 } },
        { name: 'non-JSON download error', error: { status: 500, error: new Blob(['offline']) } },
    ])('handles a $name without losing the selected range', async ({ error }) => {
        const { flow, fixture, close, download } = setup();
        submit(fixture);
        flow.codeForm.confirmationCode().value.set('012345');
        download.mockReturnValueOnce(throwError(() => error));
        submit(fixture);
        await vi.waitFor(() => {
            expect(flow.error()).toBe('CYCLE_TRACKING.EXPORT_FAILED');
        });
        expect(flow.pending()).toBe(false);
        expect(flow.model()).toMatchObject(dates);
        expect(close).not.toHaveBeenCalled();
    });
});

describe('Cycle export code timing', () => {
    it('counts delivery time against the lifetime of the code', () => {
        vi.useFakeTimers();
        const { fixture, flow, requestCode } = setup();
        const delayed = new Subject<CycleExportChallenge>();
        requestCode.mockReturnValueOnce(delayed);
        submit(fixture);
        vi.advanceTimersByTime(challenge.expiresInSeconds * MS_PER_SECOND);
        delayed.next(challenge);
        delayed.complete();
        expect(flow.awaitingCode()).toBe(false);
        expect(flow.error()).toBe('CYCLE_TRACKING.EXPORT_CODE_EXPIRED');
    });

    it('invalidates the code on a range or channel change, sharing one cooldown across channels', () => {
        vi.useFakeTimers();
        const { fixture, flow, root, requestCode, download } = setup({}, { ...owner, hasTelegramIdentity: true });
        expect(root.querySelector('fd-ui-segmented-toggle')).toBeInstanceOf(HTMLElement);
        submit(fixture);
        flow.codeForm.confirmationCode().value.set('012345');
        flow.exportForm.dateFrom().value.set('2026-10-01');
        expect(flow.challenge()).toBeNull();
        expect(flow.codeForm.confirmationCode().value()).toBe('');
        flow.sendCode();
        expect(requestCode).toHaveBeenCalledOnce();
        vi.advanceTimersByTime(challenge.resendAfterSeconds * MS_PER_SECOND);
        flow.sendCode();
        expect(requestCode).toHaveBeenLastCalledWith({ ...emailRequest, dateFrom: '2026-10-01' });
        flow.channel.set('telegram');
        expect(flow.challenge()).toBeNull();
        submit(fixture);
        expect(requestCode).toHaveBeenCalledTimes(2);
        vi.advanceTimersByTime(challenge.resendAfterSeconds * MS_PER_SECOND);
        submit(fixture);
        expect(requestCode).toHaveBeenLastCalledWith({ ...emailRequest, dateFrom: '2026-10-01', channel: 'telegram' });
        expect(download).not.toHaveBeenCalled();
    });

    it('uses the server cooldown and lifetime, discarding the old code on resend and expiry', () => {
        vi.useFakeTimers();
        const { fixture, flow, requestCode, download } = setup();
        const short = { ...challenge, expiresInSeconds: 11, resendAfterSeconds: 2 };
        requestCode.mockReturnValue(of(short));
        submit(fixture);
        flow.codeForm.confirmationCode().value.set('010101');
        flow.sendCode();
        expect(requestCode).toHaveBeenCalledOnce();
        vi.advanceTimersByTime(short.resendAfterSeconds * MS_PER_SECOND);
        flow.sendCode();
        expect(requestCode).toHaveBeenCalledTimes(2);
        expect(flow.codeForm.confirmationCode().value()).toBe('');
        vi.advanceTimersByTime(short.expiresInSeconds * MS_PER_SECOND);
        expect(flow.awaitingCode()).toBe(false);
        expect(flow.error()).toBe('CYCLE_TRACKING.EXPORT_CODE_EXPIRED');
        expect(download).not.toHaveBeenCalled();
    });
});

describe('Cycle export code availability', () => {
    it.each([
        { error: { status: 429 }, key: 'EXPORT_CODE_LIMIT' },
        { error: { status: 429, error: { error: 'CycleExport.RateLimited' } }, key: 'EXPORT_CODE_SEND_LIMIT' },
        { error: { status: 403 }, key: 'EXPORT_CODE_DENIED' },
        { error: { error: { error: 'CycleExport.Unavailable' } }, key: 'EXPORT_CODE_UNAVAILABLE' },
        { error: { status: 502 }, key: 'EXPORT_CODE_SEND_FAILED' },
    ])('does not start a challenge when sending fails ($key)', ({ error, key }) => {
        const { fixture, flow, requestCode, close } = setup();
        requestCode.mockReturnValueOnce(throwError(() => error));
        submit(fixture);
        expect(flow.error()).toBe(`CYCLE_TRACKING.${key}`);
        expect(flow.challenge()).toBeNull();
        expect(flow.resendSeconds()).toBe(0);
        expect(close).not.toHaveBeenCalled();
    });

    it('offers a route to verify Telegram when a previously linked identity is unavailable', () => {
        const { root, fixture, requestCode } = setup({}, { ...owner, email: '', isEmailConfirmed: false, hasTelegramIdentity: true });
        requestCode.mockReturnValueOnce(throwError(() => 'CycleExport.Unavailable'));
        submit(fixture);
        expect(root.textContent).toContain('CYCLE_TRACKING.EXPORT_TELEGRAM_UNAVAILABLE');
        expect(root.textContent).toContain('USER_MANAGE.SECURITY_SECTION');
    });

    it('rechecks the privacy gate before download or resend', () => {
        const allowed = signal(true);
        const { fixture, flow, download, requestCode } = setup({ canExport: allowed });
        submit(fixture);
        allowed.set(false);
        flow.codeForm.confirmationCode().value.set('001234');
        submit(fixture);
        expect(download).not.toHaveBeenCalled();
        expect(requestCode).toHaveBeenCalledOnce();
    });

    it('returns no request when cancelled', () => {
        const { flow, close } = setup();
        flow.cancel();
        expect(close).toHaveBeenCalledExactlyOnceWith(null);
    });
});

describe('Cycle export challenge ownership', () => {
    it.each(['success', 'failure'])('ignores stale %s after switching channels', outcome => {
        const { flow, requestCode } = setup({}, { ...owner, hasTelegramIdentity: true });
        const result = new Subject<CycleExportChallenge>();
        requestCode.mockReturnValueOnce(result);
        flow.sendCode();
        flow.channel.set('telegram');
        if (outcome === 'success') {
            result.next(challenge);
            result.complete();
        } else {
            result.error(new Error('offline'));
        }
        expect(flow.challenge()).toBeNull();
        expect(flow.error()).toBeNull();
        expect(flow.pending()).toBe(false);
    });
    it('rechecks actual expiry before download when the countdown has not yet ticked', () => {
        vi.useFakeTimers();
        const { flow, fixture, download } = setup();
        submit(fixture);
        flow.codeForm.confirmationCode().value.set('012345');
        vi.setSystemTime(Date.now() + challenge.expiresInSeconds * MS_PER_SECOND);
        expect(flow.awaitingCode()).toBe(true);
        submit(fixture);
        expect(download).not.toHaveBeenCalled();
        expect(flow.error()).toBe('CYCLE_TRACKING.EXPORT_CODE_EXPIRED');
    });
});
