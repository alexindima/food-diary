import { HttpErrorResponse } from '@angular/common/http';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { FD_UI_DIALOG_DATA, FdUiDialogRef } from 'fd-ui-kit';
import { of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../../src/testing/translate-testing.module';
import { adminId } from '../../../shared/models/semantics/admin-meaning';
import { AdminUsersService } from '../api/admin-users.service';
import type { AdminDiaryFeedbackPreview } from '../models/admin-diary-feedback';
import { AdminDiaryFeedbackDialogComponent } from './admin-diary-feedback-dialog';

const USER_ID = adminId<'user'>('feedback-user');
const CONFLICT = 409;
const SERVER_ERROR = 500;
const READY: Extract<AdminDiaryFeedbackPreview, { status: 'ready' }> = {
    status: 'ready',
    recipient: 'feedback@example.com',
    language: 'ru',
    subject: 'Вопрос о дневнике',
    htmlBody: '<p>Как вам дневник?</p>',
    textBody: 'Как вам дневник?',
    confirmationToken: 'reviewed-email',
};

let fixture: ComponentFixture<AdminDiaryFeedbackDialogComponent>;
let users: {
    getDiaryFeedbackPreview: ReturnType<typeof vi.fn<AdminUsersService['getDiaryFeedbackPreview']>>;
    queueDiaryFeedback: ReturnType<typeof vi.fn<AdminUsersService['queueDiaryFeedback']>>;
};
let close: ReturnType<typeof vi.fn>;

beforeEach(async () => {
    users = {
        getDiaryFeedbackPreview: vi.fn<AdminUsersService['getDiaryFeedbackPreview']>().mockReturnValue(of(READY)),
        queueDiaryFeedback: vi.fn<AdminUsersService['queueDiaryFeedback']>().mockReturnValue(of(undefined)),
    };
    close = vi.fn();
    await TestBed.configureTestingModule({
        imports: [AdminDiaryFeedbackDialogComponent],
        providers: [
            provideTranslateTesting(),
            { provide: AdminUsersService, useValue: users },
            { provide: FdUiDialogRef, useValue: { close } },
            { provide: FD_UI_DIALOG_DATA, useValue: USER_ID },
        ],
    }).compileComponents();
    fixture = TestBed.createComponent(AdminDiaryFeedbackDialogComponent);
});

const host = (): HTMLElement => fixture.nativeElement as HTMLElement;
const text = (): string => host().textContent;
const button = (key: string): HTMLButtonElement | undefined =>
    [...host().querySelectorAll('button')].find(control => control.textContent.includes(`ADMIN_DIARY_FEEDBACK.${key}`));

function press(key: string): void {
    const control = button(key);
    if (control === undefined) {
        throw new Error(`Missing diary feedback action: ${key}`);
    }
    control.click();
}

async function renderAsync(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
}

describe('Diary feedback preview and confirmation', () => {
    it('previews the selected account letter in its language and closes without queueing', async () => {
        await renderAsync();
        expect(users.getDiaryFeedbackPreview).toHaveBeenCalledWith(USER_ID);
        expect(text()).toContain(READY.recipient);
        expect(text()).toContain(READY.subject);
        expect(host().querySelector('p[lang="ru"]')?.textContent).toBe(READY.textBody);
        expect(host().querySelector('[inert] p')?.textContent).toBe(READY.textBody);
        expect(users.queueDiaryFeedback).not.toHaveBeenCalled();

        press('CLOSE');
        expect(close).toHaveBeenCalledWith(false);
    });

    it('queues the reviewed letter once and blocks closing until confirmation completes', async () => {
        const pending = new Subject<void>();
        users.queueDiaryFeedback.mockReturnValueOnce(pending);
        await renderAsync();
        press('CONFIRM');
        press('CONFIRM');
        press('CLOSE');
        expect(users.queueDiaryFeedback).toHaveBeenCalledExactlyOnceWith(USER_ID, READY.confirmationToken);
        expect(close).not.toHaveBeenCalled();
        fixture.detectChanges();
        expect(button('CLOSE')?.disabled).toBe(true);

        pending.next();
        pending.complete();
        await renderAsync();
        expect(host().querySelector('[role="status"]')?.textContent).toContain('ADMIN_DIARY_FEEDBACK.QUEUED');
        expect(button('CONFIRM')).toBeUndefined();
        press('CLOSE');
        expect(close).toHaveBeenCalledWith(true);
    });

    it('can close while loading without confirming an email', () => {
        users.getDiaryFeedbackPreview.mockReturnValueOnce(new Subject<AdminDiaryFeedbackPreview>());
        fixture.detectChanges();
        expect(text()).toContain('ADMIN_COMMON.LOADING');
        expect(button('CONFIRM')).toBeUndefined();
        press('CLOSE');
        expect(close).toHaveBeenCalledWith(false);
        expect(users.queueDiaryFeedback).not.toHaveBeenCalled();
    });
});

describe('Diary feedback unavailable preview', () => {
    it.each([
        { preview: { status: 'recipient_unavailable' }, message: 'RECIPIENT_UNAVAILABLE', queued: false },
        { preview: { status: 'template_unavailable', language: 'en' }, message: 'TEMPLATE_UNAVAILABLE', queued: false },
        { preview: { status: 'queued' }, message: 'QUEUED', queued: true },
    ] satisfies Array<{ preview: AdminDiaryFeedbackPreview; message: string; queued: boolean }>)(
        'shows $message and offers no confirmation',
        async ({ preview, message, queued }) => {
            users.getDiaryFeedbackPreview.mockReturnValueOnce(of(preview));
            await renderAsync();
            expect(text()).toContain(`ADMIN_DIARY_FEEDBACK.${message}`);
            expect(button('CONFIRM')).toBeUndefined();
            press('CLOSE');
            expect(close).toHaveBeenCalledWith(queued);
        },
    );

    it('allows retrying a failed preview without queueing anything', async () => {
        users.getDiaryFeedbackPreview.mockReturnValueOnce(throwError(() => new Error('Unavailable')));
        await renderAsync();
        expect(text()).toContain('ADMIN_DIARY_FEEDBACK.PREVIEW_FAILED');
        expect(button('CONFIRM')).toBeUndefined();
        press('RETRY');
        await renderAsync();
        expect(text()).toContain(READY.subject);
        expect(users.queueDiaryFeedback).not.toHaveBeenCalled();
    });
});

describe('Diary feedback confirmation errors', () => {
    it.each([new Error('Unavailable'), new HttpErrorResponse({ status: SERVER_ERROR })])(
        'shows a queueing error and lets the administrator retry the reviewed message',
        async error => {
            users.queueDiaryFeedback.mockReturnValueOnce(throwError(() => error));
            await renderAsync();
            press('CONFIRM');
            await renderAsync();
            expect(host().querySelector('[role="alert"]')?.textContent).toContain('ADMIN_DIARY_FEEDBACK.QUEUE_FAILED');
            expect(text()).toContain(READY.subject);
            press('CONFIRM');
            await renderAsync();
            expect(users.queueDiaryFeedback.mock.calls).toEqual([
                [USER_ID, READY.confirmationToken],
                [USER_ID, READY.confirmationToken],
            ]);
        },
    );

    it('reloads a changed draft and waits for its separate confirmation', async () => {
        const changed = new Subject<AdminDiaryFeedbackPreview>();
        const firstConfirmation = new Subject<void>();
        users.getDiaryFeedbackPreview.mockReturnValueOnce(of(READY)).mockReturnValueOnce(changed);
        users.queueDiaryFeedback.mockReturnValueOnce(firstConfirmation);
        await renderAsync();
        press('CONFIRM');
        firstConfirmation.error(new HttpErrorResponse({ status: CONFLICT }));
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(text()).toContain('ADMIN_COMMON.LOADING');
        });
        expect(text()).not.toContain('ADMIN_DIARY_FEEDBACK.CHANGED');
        expect(button('CONFIRM')).toBeUndefined();

        const updated = { ...READY, subject: 'Обновлённый вопрос', confirmationToken: 'updated-email' };
        changed.next(updated);
        changed.complete();
        await renderAsync();
        expect(text()).toContain(updated.subject);
        expect(host().querySelector('[role="alert"]')?.textContent).toContain('ADMIN_DIARY_FEEDBACK.CHANGED');
        expect(users.queueDiaryFeedback).toHaveBeenCalledOnce();
        press('CONFIRM');
        await renderAsync();
        expect(users.queueDiaryFeedback).toHaveBeenLastCalledWith(USER_ID, updated.confirmationToken);
    });
});
