import { TestBed } from '@angular/core/testing';
import { FdUiToastRef, FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../testing/translate-testing.module';
import { SessionEventsService } from '../auth/session-events.service';
import { entityId } from '../models/semantics/entity-id';
import { NotificationService } from './notification.service';
import { NotificationSwipeService } from './notification-swipe.service';

describe('Notification swipe grace period', () => {
    it.each(['undo', 'expired', 'logout'])('handles %s without a second write', action => {
        const ref = new FdUiToastRef(vi.fn());
        const markAsRead = vi.fn().mockReturnValue(of(void 0));
        const sessionEnded$ = new Subject<void>();
        TestBed.configureTestingModule({
            providers: [
                provideTranslateTesting(),
                { provide: SessionEventsService, useValue: { sessionEnded$, authenticated$: new Subject<void>() } },
                { provide: NotificationService, useValue: { markAsRead, notifications: (): never[] => [] } },
                { provide: FdUiToastService, useValue: { success: (): FdUiToastRef => ref } },
            ],
        });
        const service = TestBed.inject(NotificationSwipeService);
        const id = entityId<'notification'>('n');
        service.stage(id);
        service.stage(id);
        expect(service.pending().has(id)).toBe(true);
        expect(markAsRead).not.toHaveBeenCalled();
        if (action === 'logout') {
            sessionEnded$.next();
        }
        ref.notifyDismiss(action === 'undo');
        expect(service.pending().has(id)).toBe(false);
        expect(markAsRead).toHaveBeenCalledTimes(action === 'expired' ? 1 : 0);
    });
});
