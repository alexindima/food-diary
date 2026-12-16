import { signal, type WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, Subject } from 'rxjs';
import { expect, it, type Mock, vi } from 'vitest';

import { type AdminId, adminId } from '../../../shared/models/semantics/admin-meaning';
import { AdminAuthService } from '../../admin-auth/contracts/admin-session';
import { AdminMailInboxService } from '../api/admin-mail-inbox.service';
import type { AdminMailInboxUnreadCounts } from '../models/admin-mail-inbox.data';
import { AdminMailInboxPreferences, INCOMING_MAILBOXES, type IncomingMailbox } from './admin-mail-inbox-preferences';
import { AdminMailUnreadSummary } from './admin-mail-unread-summary';

const FIRST_ADMIN = adminId<'user'>('first-admin');
const SECOND_ADMIN = adminId<'user'>('second-admin');
const BEFORE: AdminMailInboxUnreadCounts = { totalUnread: 1, commonUnread: 1, byMailbox: {} };
const EMPTY_INBOX: AdminMailInboxUnreadCounts = { totalUnread: 0, commonUnread: 0, byMailbox: {} };

function setupSummary(): {
    user: WritableSignal<AdminId<'user'> | null>;
    isAdmin: WritableSignal<boolean>;
    sessionUnavailable: WritableSignal<boolean>;
    hiddenRecipients: WritableSignal<IncomingMailbox[]>;
    getUnreadSummary: Mock<AdminMailInboxService['getUnreadSummary']>;
    summary: AdminMailUnreadSummary;
} {
    const user = signal<AdminId<'user'> | null>(FIRST_ADMIN);
    const isAdmin = signal(true);
    const sessionUnavailable = signal(false);
    const hiddenRecipients = signal<IncomingMailbox[]>([]);
    const getUnreadSummary = vi.fn<AdminMailInboxService['getUnreadSummary']>().mockReturnValue(of(BEFORE));
    TestBed.configureTestingModule({
        providers: [
            AdminMailUnreadSummary,
            { provide: AdminAuthService, useValue: { getUserId: user, isAdmin, sessionUnavailable } },
            { provide: AdminMailInboxService, useValue: { getUnreadSummary } },
            { provide: AdminMailInboxPreferences, useValue: { hiddenRecipients } },
        ],
    });

    return { user, isAdmin, sessionUnavailable, hiddenRecipients, getUnreadSummary, summary: TestBed.inject(AdminMailUnreadSummary) };
}

it('only loads counts for an available administrator session', () => {
    const { summary, isAdmin, sessionUnavailable, getUnreadSummary } = setupSummary();
    isAdmin.set(false);
    summary.setMode('sidebar');
    TestBed.tick();
    expect(getUnreadSummary).not.toHaveBeenCalled();

    isAdmin.set(true);
    TestBed.tick();
    expect(summary.value()).toEqual(BEFORE);
    sessionUnavailable.set(true);
    TestBed.tick();
    expect(summary.value()).toBeNull();
    expect(getUnreadSummary).toHaveBeenCalledOnce();
});

it('uses one timer, polling the sidebar every 30 seconds and open mail every 10 seconds', async () => {
    const sidebarInterval = 30_000;
    const mailInterval = 10_000;
    vi.useFakeTimers();
    try {
        const { summary, getUnreadSummary } = setupSummary();
        summary.setMode('sidebar');
        TestBed.tick();
        await vi.advanceTimersByTimeAsync(sidebarInterval - 1);
        expect(getUnreadSummary).toHaveBeenCalledOnce();
        getUnreadSummary.mockReturnValueOnce(of(EMPTY_INBOX));
        await vi.advanceTimersByTimeAsync(1);
        TestBed.tick();
        expect(summary.value()).toEqual(EMPTY_INBOX);

        getUnreadSummary.mockClear();
        summary.setMode('mail');
        TestBed.tick();
        expect(getUnreadSummary).toHaveBeenCalledOnce();
        await vi.advanceTimersByTimeAsync(mailInterval);
        TestBed.tick();
        expect(getUnreadSummary).toHaveBeenCalledTimes(2);

        getUnreadSummary.mockClear();
        summary.setMode('sidebar');
        TestBed.tick();
        await vi.advanceTimersByTimeAsync(sidebarInterval);
        TestBed.tick();
        expect(getUnreadSummary).toHaveBeenCalledOnce();
        summary.setMode('off');
        TestBed.tick();
        await vi.advanceTimersByTimeAsync(sidebarInterval);
        TestBed.tick();
        expect(getUnreadSummary).toHaveBeenCalledOnce();
        expect(summary.value()).toBeNull();
    } finally {
        vi.useRealTimers();
    }
});

it('preserves counts while refreshing one admin and clears them when the account changes', async () => {
    const { user, hiddenRecipients, getUnreadSummary, summary } = setupSummary();
    summary.setMode('mail');
    TestBed.tick();
    expect(summary.value()).toEqual(BEFORE);

    const refresh = new Subject<AdminMailInboxUnreadCounts>();
    getUnreadSummary.mockReturnValueOnce(refresh);
    summary.invalidate();
    TestBed.tick();
    expect(summary.value()).toEqual(BEFORE);
    refresh.error(new Error('Unavailable'));
    TestBed.tick();
    expect(summary.value()).toEqual(BEFORE);

    const otherAccount = new Subject<AdminMailInboxUnreadCounts>();
    getUnreadSummary.mockReturnValueOnce(otherAccount);
    user.set(SECOND_ADMIN);
    hiddenRecipients.set(['support@fooddiary.club']);
    TestBed.tick();

    expect(summary.value()).toBeNull();
    expect(getUnreadSummary).toHaveBeenLastCalledWith(INCOMING_MAILBOXES, ['support@fooddiary.club']);
    otherAccount.next(EMPTY_INBOX);
    await vi.waitFor(() => {
        TestBed.tick();
        expect(summary.value()).toEqual(EMPTY_INBOX);
    });
    user.set(null);
    TestBed.tick();
    expect(summary.value()).toBeNull();
});

it('refreshes unread counts when the tab becomes visible', async () => {
    const visibility = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    try {
        const { getUnreadSummary, summary } = setupSummary();
        summary.setMode('sidebar');
        TestBed.tick();
        expect(summary.value()).toEqual(BEFORE);

        getUnreadSummary.mockReturnValueOnce(of(EMPTY_INBOX));
        visibility.mockReturnValue(false);
        document.dispatchEvent(new Event('visibilitychange'));
        await vi.waitFor(() => {
            TestBed.tick();
            expect(summary.value()).toEqual(EMPTY_INBOX);
        });
    } finally {
        visibility.mockRestore();
    }
});
