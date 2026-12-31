import { TestBed } from '@angular/core/testing';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { defer, of, Subject } from 'rxjs';
import { expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import type { DietologistRecommendation } from '../../../../shared/models/dietologist.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { RecommendationsFacade } from '../../../recommendations/contracts/recommendation-thread';
import { DietologistFacade } from '../../lib/dietologist.facade';
import { createClient } from './dietologist-clients-lib/dietologist-clients.test-data';
import { rosterRows, visibleRows } from './dietologist-clients-lib/roster';
import { RosterItemComponent } from './dietologist-clients-list/roster-item';
import { RosterMessageComponent } from './roster-message';

const reply: DietologistRecommendation = {
    id: entityId<'recommendation'>('advice'),
    dietologistUserId: entityId<'user'>('dietologist'),
    dietologistFirstName: null,
    dietologistLastName: null,
    isRead: true,
    readAtUtc: null,
    createdAtUtc: createClient().acceptedAtUtc,
    text: 'Meal',
    lastClientReplyAtUtc: createClient().acceptedAtUtc,
    lastCommentId: entityId<'recommendation-comment'>('visible-comment'),
    lastClientReplyText: 'Question',
    hasUnreadReplies: true,
    canComment: true,
};
it('quick reply acknowledges only the displayed comment before posting and still replies if the read check fails', () => {
    const rows = rosterRows([createClient(), createClient({ userId: entityId<'user'>('second'), latestReply: reply })], [], 'en');
    const unread = visibleRows(rows, { filter: 'reply', search: '', order: 'priority' }, 'en');
    expect(unread).toHaveLength(1);
    const acknowledgement = new Subject<void>();
    const posted = new Subject<void>();
    const createComment = vi.fn(() => posted);
    const markAsRead = vi.fn(() => acknowledgement);
    const close = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            { provide: FdUiDialogRef, useValue: { close } },
            { provide: FD_UI_DIALOG_DATA, useValue: requiredItem(unread, 0) },
            { provide: RecommendationsFacade, useValue: { createComment, markAsRead } },
            { provide: DietologistFacade, useValue: {} },
            { provide: FdUiToastService, useValue: { success: vi.fn(), error: vi.fn() } },
        ],
    });
    const fixture = TestBed.createComponent(RosterMessageComponent);
    const editor = fixture.componentInstance;
    editor['message'].text().value.set('  Response  ');
    editor['send']();
    editor['send']();
    expect(createComment).toHaveBeenCalledExactlyOnceWith(reply.id, { text: 'Response' });
    expect(markAsRead).toHaveBeenCalledExactlyOnceWith(reply.id, reply.lastCommentId);
    expect(posted.observed).toBe(false);
    acknowledgement.error(new Error('Newer comment'));
    expect(posted.observed).toBe(true);
    expect(close).not.toHaveBeenCalled();
    posted.next();
    posted.complete();
    expect(close).toHaveBeenCalledExactlyOnceWith(true);
});
it('binds new recommendations to the reviewed invitation, rejects failed delivery and reuses the request on retry', () => {
    const client = createClient();
    const error = vi.fn();
    const success = vi.fn();
    const deliver = vi.fn<() => boolean>().mockReturnValueOnce(false).mockReturnValueOnce(true);
    const bulkCreateRecommendations = vi.fn<DietologistFacade['bulkCreateRecommendations']>((_ids, _text, idempotencyKey) =>
        defer(() =>
            of({
                idempotencyKey,
                recipients: [
                    {
                        clientUserId: client.userId,
                        succeeded: deliver(),
                        recommendationId: null,
                        wasAlreadyProcessed: false,
                        errorCode: null,
                    },
                ],
            }),
        ),
    );
    const close = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            { provide: FdUiDialogRef, useValue: { close } },
            { provide: FD_UI_DIALOG_DATA, useValue: requiredItem(rosterRows([client], [], 'en'), 0) },
            { provide: RecommendationsFacade, useValue: {} },
            { provide: DietologistFacade, useValue: { bulkCreateRecommendations } },
            { provide: FdUiToastService, useValue: { success, error } },
        ],
    });
    const editor = TestBed.createComponent(RosterMessageComponent).componentInstance;
    editor['message'].text().value.set('   ');
    editor['send']();
    expect(editor['error']()).toBeTruthy();
    expect(bulkCreateRecommendations).not.toHaveBeenCalled();
    editor['message'].text().value.set('Hello');
    editor['send']();
    expect(close).not.toHaveBeenCalled();
    expect(success).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledTimes(1);
    editor['send']();
    expect(bulkCreateRecommendations).toHaveBeenCalledExactlyOnceWith([client.userId], 'Hello', expect.any(String), [client.invitationId]);
    expect(deliver).toHaveBeenCalledTimes(2);
    expect(close).toHaveBeenCalledExactlyOnceWith(true);
});

it('distinguishes unread replies from a read thread and shows today and the overdue task', () => {
    TestBed.configureTestingModule({ providers: [provideTranslateTesting()] });
    const client = createClient();
    const today = utcInstant(new Date().toISOString());
    const task = {
        id: entityId<'client-task'>('task'),
        title: 'Lunch',
        dietologistUserId: reply.dietologistUserId,
        clientUserId: client.userId,
        details: null,
        dueAtUtc: client.acceptedAtUtc,
        createdAtUtc: client.acceptedAtUtc,
        statusChangedAtUtc: null,
        status: 'Open' as const,
        isOverdue: true,
    };
    const rows = rosterRows(
        [true, false].map(hasUnreadReplies =>
            createClient({ taskPreview: [task], latestReply: { ...reply, hasUnreadReplies, lastClientReplyAtUtc: today } }),
        ),
        [],
        'en',
    );
    const fixture = TestBed.createComponent(RosterItemComponent);
    fixture.componentRef.setInput('item', requiredItem(rows, 0));
    fixture.detectChanges();
    expect(fixture.componentInstance['day']()).toBe('today');
    expect(fixture.componentInstance['quick']()).toBe(true);
    expect(fixture.componentInstance['tags']().map(tag => tag.key)).toEqual(['NEW', 'LATE']);
    expect(requiredItem(rows, 0).excerpt).toBe('Question');
    expect(requiredItem(rows, 1).excerpt).toBe('Lunch');
    fixture.componentRef.setInput('item', requiredItem(rows, 1));
    expect(fixture.componentInstance['quick']()).toBe(false);
});

it.each([false, true])('only sends to a writable thread and skips acknowledgement for an already read reply (%s)', canWrite => {
    const row = requiredItem(rosterRows([createClient({ latestReply: { ...reply, hasUnreadReplies: false } })], [], 'en'), 0);
    const createComment = vi.fn(() => of(undefined));
    const markAsRead = vi.fn();
    const close = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            { provide: FdUiDialogRef, useValue: { close } },
            { provide: FD_UI_DIALOG_DATA, useValue: { ...row, canWrite } },
            { provide: RecommendationsFacade, useValue: { createComment, markAsRead } },
            { provide: DietologistFacade, useValue: {} },
            { provide: FdUiToastService, useValue: { success: vi.fn(), error: vi.fn() } },
        ],
    });
    const editor = TestBed.createComponent(RosterMessageComponent).componentInstance;
    editor['message'].text().value.set('Hello');
    editor['send']();
    expect(markAsRead).not.toHaveBeenCalled();
    expect(createComment).toHaveBeenCalledTimes(canWrite ? 1 : 0);
    expect(close).toHaveBeenCalledTimes(canWrite ? 1 : 0);
});
