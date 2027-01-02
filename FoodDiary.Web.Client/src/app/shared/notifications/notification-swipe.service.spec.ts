import { TestBed } from '@angular/core/testing';
import { FdUiToastRef, FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../testing/translate-testing.module';
import { SessionEventsService } from '../auth/session-events.service';
import { entityId } from '../models/semantics/entity-id';
import { NotificationService } from './notification.service';
import { NotificationSwipeService } from './notification-swipe.service';

describe('Notification swipe grace period', () => {
    it.each(['undo', 'expired', 'logout', 'read elsewhere', 'failure'])('handles %s without a second write', action => {
        const ref = new FdUiToastRef(vi.fn());
        const id = entityId<'notification'>('n');
        const markAsRead = vi.fn().mockReturnValue(action === 'failure' ? throwError(() => new Error('offline')) : of(void 0));
        const error = vi.fn();
        const notifications = (): Array<{ id: string; isRead: boolean }> => [{ id, isRead: action === 'read elsewhere' }];
        const sessionEnded$ = new Subject<void>();
        TestBed.configureTestingModule({
            providers: [
                provideTranslateTesting(),
                { provide: SessionEventsService, useValue: { sessionEnded$, authenticated$: new Subject<void>() } },
                { provide: NotificationService, useValue: { markAsRead, notifications } },
                { provide: FdUiToastService, useValue: { success: (): FdUiToastRef => ref, error } },
            ],
        });
        const service = TestBed.inject(NotificationSwipeService);
        service.stage(id);
        service.stage(id);
        expect(service.pending().has(id)).toBe(true);
        expect(markAsRead).not.toHaveBeenCalled();
        if (action === 'logout') {
            sessionEnded$.next();
        }
        ref.notifyDismiss(action === 'undo');
        expect(service.pending().has(id)).toBe(false);
        expect(markAsRead).toHaveBeenCalledTimes(action === 'expired' || action === 'failure' ? 1 : 0);
        expect(error.mock.calls).toEqual(action === 'failure' ? [['NOTIFICATIONS.MARK_READ_ERROR']] : []);
    });
});
