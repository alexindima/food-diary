import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, type Mock, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import type { BulkRecommendationResult, ClientSummary } from '../../../../shared/models/dietologist.data';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { DietologistFacade } from '../../lib/dietologist.facade';
import { createClient } from '../../pages/clients/dietologist-clients-lib/dietologist-clients.test-data';
import { BulkRecommendationDialogComponent, BulkRecommendationDraft } from './bulk-recommendation-dialog';
import { MAX_BULK_RECIPIENTS } from './bulk-recommendation-draft';

const first = createClient();
const second = createClient({
    userId: entityId<'user'>('client-2'),
    invitationId: entityId<'dietologist-invitation'>('second'),
    firstName: 'Мария',
    email: 'maria@example.test',
});
const advice = 'A personal recommendation';
const TOO_LONG = 2001;

type Composer = {
    fixture: ComponentFixture<BulkRecommendationDialogComponent>;
    component: BulkRecommendationDialogComponent;
    host: HTMLElement;
    draft: BulkRecommendationDraft;
    select: (client: ClientSummary, checked?: boolean) => void;
    submit: () => void;
    send: Mock<DietologistFacade['bulkCreateRecommendations']>;
    close: Mock;
    error: Mock;
};

function prepare(clients: ClientSummary[] = [first, second], draft = new BulkRecommendationDraft()): Composer {
    const close = vi.fn();
    const send = vi.fn<DietologistFacade['bulkCreateRecommendations']>();
    const error = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            { provide: FD_UI_DIALOG_DATA, useValue: { clients, draft } },
            { provide: FdUiDialogRef, useValue: { close } },
            { provide: FdUiToastService, useValue: { error, success: vi.fn() } },
            { provide: DietologistFacade, useValue: { bulkCreateRecommendations: send } },
        ],
    });
    const fixture = TestBed.createComponent(BulkRecommendationDialogComponent);
    const host = fixture.nativeElement as HTMLElement;
    const component = fixture.componentInstance;
    fixture.detectChanges();
    function select(client: ClientSummary, checked = true): void {
        const item = component['visible']().find(row => row.id === client.userId);
        if (item === undefined) {
            throw new Error('Missing recipient');
        }
        component['select'](item, checked);
    }
    function submit(): void {
        component['submit']();
        fixture.detectChanges();
    }
    return { fixture, host, component, draft, select, submit, send, close, error };
}

function recipient(client: ClientSummary, succeeded = true): BulkRecommendationResult['recipients'][number] {
    return {
        clientUserId: client.userId,
        succeeded,
        recommendationId: succeeded ? entityId<'recommendation'>('delivery') : null,
        wasAlreadyProcessed: false,
        errorCode: succeeded ? null : 'Denied',
    };
}

describe('Bulk recommendation composer', () => {
    it.each(['   ', '\t\n', '\u00A0', 'x'.repeat(TOO_LONG)])('blocks empty or oversized messages (case %#)', text => {
        const { draft, select, host, submit, send, component } = prepare();
        select(first);
        draft.message.set({ text });
        submit();
        expect(component['review']()).toBeNull();
        expect(host.querySelector('textarea')?.getAttribute('aria-invalid')).toBe('true');
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('FORM_ERRORS.');
        expect(send).not.toHaveBeenCalled();
    });

    it('filters a long list by email and name without losing previous choices and limits selected recipients', () => {
        const clients = Array.from({ length: MAX_BULK_RECIPIENTS - 1 }, (_, n) =>
            createClient({
                userId: entityId<'user'>(`client-extra-${n}`),
                invitationId: entityId<'dietologist-invitation'>(`extra-${n}`),
            }),
        );
        const { draft, component, select, submit } = prepare([first, second, ...clients]);
        select(first);
        component['search'].set(' МАРИЯ ');
        expect(component['visible']().map(row => row.id)).toEqual([second.userId]);
        component['search'].set('maria@');
        select(second);
        expect(draft.selected().size).toBe(2);
        component['search'].set(null);
        const pageSize = component['pageSize'];
        expect(component['visible']()).toHaveLength(pageSize);
        for (const [index, client] of clients.entries()) {
            component['pageIndex'].set(Math.floor((index + 2) / pageSize));
            select(client);
        }
        expect(draft.selected().size).toBe(MAX_BULK_RECIPIENTS);
        const overflow = requiredItem(component['recipients'](), MAX_BULK_RECIPIENTS);
        draft.toggle(overflow, true);
        expect(draft.selected().has(overflow.id)).toBe(false);
        expect(component['visible']().at(-1)?.disabled).toBe(true);
        component['pageIndex'].set(0);
        select(first, false);
        component['pageIndex'].set(Math.floor(MAX_BULK_RECIPIENTS / pageSize));
        expect(component['visible']().at(-1)?.disabled).toBe(false);
        draft.message.set({ text: advice });
        component['search'].set('no results');
        submit();
        expect(component['review']()?.recipients).toHaveLength(MAX_BULK_RECIPIENTS - 1);
    });

    it('drops a stale invitation and excludes clients who revoked all permissions from a restored draft', () => {
        const draft = new BulkRecommendationDraft();
        draft.selected.set(
            new Map([
                [first.userId, first.invitationId],
                [second.userId, second.invitationId],
            ]),
        );
        const revoked = { ...second, permissions: { ...second.permissions, shareProfile: false, shareMeals: false } };
        const reconnected = { ...first, invitationId: entityId<'dietologist-invitation'>('new') };
        const { component, select, submit } = prepare([reconnected, revoked], draft);
        expect(draft.selected().size).toBe(0);
        select(revoked);
        draft.message.set({ text: advice });
        submit();
        expect(component['review']()).toBeNull();
        select(reconnected);
        submit();
        expect(component['review']()?.recipients).toMatchObject([{ id: first.userId, invitationId: 'new' }]);
    });
});

describe('Bulk recommendation confirmation', () => {
    it('protects the reviewed snapshot, locks all controls while sending and clears touched fields after success', () => {
        const { draft, select, submit, component, host, send, close, fixture } = prepare();
        const request = new Subject<BulkRecommendationResult>();
        send.mockReturnValue(request);
        draft.message.set({ text: advice });
        select(first);
        select(second);
        submit();
        expect(send).not.toHaveBeenCalled();
        draft.message.set({ text: 'Changed since review' });
        component['messageForm'].text().markAsTouched();
        submit();
        submit();
        component['back']();
        expect(close).not.toHaveBeenCalled();
        expect(send).toHaveBeenCalledExactlyOnceWith([first.userId, second.userId], advice, expect.any(String), [
            first.invitationId,
            second.invitationId,
        ]);
        const controls = [...host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
        expect(controls).toHaveLength(2);
        expect(controls.every(control => control.disabled)).toBe(true);
        expect(host.querySelector('textarea')?.disabled).toBe(true);
        expect(host.querySelector<HTMLButtonElement>('.fd-ui-dialog__close-button')?.disabled).toBe(true);
        request.next({ idempotencyKey: requiredItem(send.mock.calls, 0)[2], recipients: [recipient(first), recipient(second)] });
        request.complete();
        fixture.detectChanges();
        expect(close).toHaveBeenCalledExactlyOnceWith(true);
        expect(draft.isDirty()).toBe(false);
        expect(component['messageForm'].text().touched()).toBe(false);
    });

    it.each([true, false])('retries only failed recipients after a complete response (first succeeded: %s)', firstSucceeded => {
        const { draft, select, submit, send } = prepare();
        send.mockImplementationOnce((_ids, _text, key) =>
            of({ idempotencyKey: key, recipients: [recipient(first, firstSucceeded), recipient(second, false)] }),
        ).mockImplementationOnce((_ids, _text, key) =>
            of({ idempotencyKey: key, recipients: firstSucceeded ? [recipient(second)] : [recipient(first), recipient(second)] }),
        );
        draft.message.set({ text: advice });
        select(first);
        select(second);
        submit();
        submit();
        expect(draft.message().text).toBe(advice);
        const expected = firstSucceeded ? [second.userId] : [first.userId, second.userId];
        expect([...draft.selected().keys()]).toEqual(expected);
        submit();
        submit();
        expect(requiredItem(send.mock.calls, 1)[0]).toEqual(expected);
        expect(requiredItem(send.mock.calls, 1)[2]).not.toBe(requiredItem(send.mock.calls, 0)[2]);
        expect(draft.isDirty()).toBe(false);
    });
});

describe('Bulk recommendation retry identity', () => {
    it.each(['text', 'recipients', 'order', 'whitespace', 'missing', 'duplicate', 'wrong key'])(
        'uses the right retry identity for %s',
        change => {
            const { draft, select, submit, send, close, error } = prepare();
            send.mockImplementationOnce((_ids, _text, key) => {
                if (change === 'missing') {
                    return of({ idempotencyKey: key, recipients: [recipient(first)] });
                }
                if (change === 'duplicate') {
                    return of({ idempotencyKey: key, recipients: [recipient(first), recipient(first)] });
                }
                if (change === 'wrong key') {
                    return of({ idempotencyKey: 'wrong', recipients: [recipient(first), recipient(second)] });
                }
                return throwError(() => new Error('connection lost'));
            }).mockReturnValueOnce(throwError(() => new Error('unavailable')));
            draft.message.set({ text: advice });
            select(first);
            select(second);
            submit();
            submit();
            expect(close).not.toHaveBeenCalled();
            expect(error).toHaveBeenCalledWith('BULK_RECOMMENDATIONS.ERROR');
            expect(draft.selected().size).toBe(2);
            if (change === 'text') {
                draft.message.set({ text: 'Other' });
            }
            if (change === 'recipients') {
                select(first, false);
            }
            if (change === 'order') {
                select(first, false);
                select(first);
            }
            if (change === 'whitespace') {
                draft.message.set({ text: `  ${advice}   ` });
            }
            submit();
            submit();
            const original = requiredItem(send.mock.calls, 0);
            const retried = requiredItem(send.mock.calls, 1);
            if (change === 'text' || change === 'recipients') {
                expect(retried[2]).not.toBe(original[2]);
            } else {
                expect(retried).toEqual(original);
            }
        },
    );
});
