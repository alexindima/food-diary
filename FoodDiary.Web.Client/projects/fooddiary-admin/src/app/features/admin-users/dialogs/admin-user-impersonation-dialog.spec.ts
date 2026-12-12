import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { provideAdminTranslateTesting } from '../../../../testing/admin-translate-testing';
import { AdminUsersService } from '../api/admin-users.service';
import { AdminUserImpersonationDialogComponent } from './admin-user-impersonation-dialog';

const user = {
    id: 'u1',
    email: 'user@example.com',
    username: 'alex',
    isActive: true,
    isEmailConfirmed: true,
    createdOnUtc: '2026-01-01T00:00:00Z',
    roles: [],
};

const response = {
    code: 'code',
    expiresAtUtc: '2026-01-01T00:10:00Z',
    reason: 'Support case investigation',
};

let component: AdminUserImpersonationDialogComponent;
let fixture: ComponentFixture<AdminUserImpersonationDialogComponent>;
let usersService: { startImpersonation: ReturnType<typeof vi.fn> };
let dialogRef: { close: ReturnType<typeof vi.fn> };

beforeEach(async () => {
    usersService = { startImpersonation: vi.fn() };
    dialogRef = { close: vi.fn() };
    usersService.startImpersonation.mockReturnValue(of(response));

    await TestBed.configureTestingModule({
        imports: [AdminUserImpersonationDialogComponent],
        providers: [
            provideAdminTranslateTesting(),
            { provide: AdminUsersService, useValue: usersService },
            { provide: FdUiDialogRef, useValue: dialogRef },
            { provide: FD_UI_DIALOG_DATA, useValue: user },
        ],
    }).compileComponents();

    fixture = TestBed.createComponent(AdminUserImpersonationDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
});

function enterReason(reason: string): HTMLButtonElement {
    const element = fixture.nativeElement as HTMLElement;
    const textarea = element.querySelector('textarea');
    if (textarea === null) {
        throw new Error('Expected the impersonation reason.');
    }
    textarea.value = reason;
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    const submit = element.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (submit === null) {
        throw new Error('Expected the impersonation submit button.');
    }
    return submit;
}

describe('Admin impersonation reason validation through the form', () => {
    const REASON_MINIMUM = 10;
    const REASON_MAXIMUM = 500;
    it.each([
        { reason: ' '.repeat(REASON_MINIMUM), message: 'Reason must be at least 10 characters.' },
        { reason: '   Short!   ', message: 'Reason must be at least 10 characters.' },
        { reason: 'r'.repeat(REASON_MAXIMUM + 1), message: 'Reason must be 500 characters or fewer.' },
    ])('blocks the request and displays $message', async ({ reason, message }) => {
        const element = fixture.nativeElement as HTMLElement;
        enterReason(reason).click();
        await fixture.whenStable();
        fixture.detectChanges();

        expect(usersService.startImpersonation).not.toHaveBeenCalled();
        expect(dialogRef.close).not.toHaveBeenCalled();
        expect(element.querySelector('[role="alert"]')?.textContent).toContain(message);
    });
});

describe('AdminUserImpersonationDialogComponent', () => {
    it('should require a reason', () => {
        component['submit']();

        expect(usersService.startImpersonation).not.toHaveBeenCalled();
        expect(component['reasonError']()).toBe('ADMIN_USER.IMPERSONATION.REQUIRED');
    });

    it('should validate minimum reason length', () => {
        component['form'].reason().value.set('too short');
        component['submit']();

        expect(usersService.startImpersonation).not.toHaveBeenCalled();
        expect(component['reasonError']()).toBe('ADMIN_USER.IMPERSONATION.TOO_SHORT');
    });

    it('starts impersonation from the submit button with a trimmed reason and closes with the response', async () => {
        const submit = enterReason(' Support case investigation ');
        expect(submit.disabled).toBe(false);
        submit.click();
        await fixture.whenStable();

        expect(usersService.startImpersonation).toHaveBeenCalledExactlyOnceWith('u1', 'Support case investigation');
        expect(dialogRef.close).toHaveBeenCalledExactlyOnceWith(response);
    });

    it('should prevent native form submit when starting impersonation', async () => {
        component['form'].reason().value.set(' Support case investigation ');
        fixture.detectChanges();

        const form = (fixture.nativeElement as HTMLElement).querySelector('form');
        expect(form).not.toBeNull();

        const submitEvent = new Event('submit', { bubbles: true, cancelable: true });
        const wasNotCancelled = form?.dispatchEvent(submitEvent);
        await fixture.whenStable();

        expect(wasNotCancelled).toBe(false);
        expect(submitEvent.defaultPrevented).toBe(true);
        expect(usersService.startImpersonation).toHaveBeenCalledWith('u1', 'Support case investigation');
    });

    it('should show submit error on failure', async () => {
        usersService.startImpersonation.mockReturnValueOnce(throwError(() => new Error('failed')));
        component['form'].reason().value.set('Support case investigation');
        component['submit']();

        expect(dialogRef.close).not.toHaveBeenCalled();
        await vi.waitFor(() => {
            expect(component['submitError']()).toBe('ADMIN_USER.IMPERSONATION.ERROR');
        });
        expect(component['isSubmitting']()).toBe(false);
    });

    it('locks the reason and dismissal during a pending request, then preserves the reason for retry', async () => {
        const pending = new Subject<typeof response>();
        usersService.startImpersonation.mockReturnValueOnce(pending);
        component['formModel'].set({ reason: 'Support case investigation' });
        component['submit']();
        fixture.detectChanges();
        const element = fixture.nativeElement as HTMLElement;
        expect(element.querySelector<HTMLTextAreaElement>('textarea')?.disabled).toBe(true);
        expect(element.querySelector<HTMLButtonElement>('.fd-ui-dialog__close-button')?.disabled).toBe(true);
        component['close']();
        expect(dialogRef.close).not.toHaveBeenCalled();

        pending.error(new Error('offline'));
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(element.querySelector<HTMLTextAreaElement>('textarea')?.disabled).toBe(false);
        });
        expect(component['formModel']().reason).toBe('Support case investigation');
        component['submit']();
        await vi.waitFor(() => {
            expect(dialogRef.close).toHaveBeenCalledWith(response);
        });
    });

    it('should close with null on cancel', () => {
        component['close']();

        expect(dialogRef.close).toHaveBeenCalledWith(null);
    });
});
