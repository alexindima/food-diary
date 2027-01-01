import { inject, Service, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { EMPTY, finalize, merge, switchMap, takeUntil } from 'rxjs';

import { SessionEventsService } from '../auth/session-events.service';
import type { NotificationId } from '../models/semantics/entity-id';
import { NotificationService } from './notification.service';

// The toast outlives the dialog. Only commit on expiry, so Undo never reopens
// a notification that was read on another device while the toast was visible.
@Service()
export class NotificationSwipeService {
    private readonly notifications = inject(NotificationService);
    private readonly toast = inject(FdUiToastService);
    private readonly translate = inject(TranslateService);
    private readonly sessions = inject(SessionEventsService);
    private readonly reset = merge(this.sessions.authenticated$, this.sessions.sessionEnded$);
    private readonly staged = signal<ReadonlySet<NotificationId>>(new Set());
    public readonly pending = this.staged.asReadonly();

    public constructor() {
        this.reset.pipe(takeUntilDestroyed()).subscribe(() => {
            this.staged.set(new Set());
        });
    }

    public stage(id: NotificationId): void {
        if (this.staged().has(id)) {
            return;
        }
        this.staged.update(current => new Set(current).add(id));
        const ref = this.toast.success(this.translate.instant('NOTIFICATIONS.SWIPED'), {
            action: this.translate.instant('NOTIFICATIONS.UNDO'),
            key: 'notifications-swipe',
            duration: 5000,
        });
        const cleanup = this.reset.subscribe(() => {
            ref.dismiss();
        });
        ref.afterDismissed()
            .pipe(
                switchMap(result =>
                    result.dismissedByAction || this.notifications.notifications().some(item => item.id === id && item.isRead)
                        ? EMPTY
                        : this.notifications.markAsRead(id),
                ),
                takeUntil(this.reset),
                finalize(() => {
                    cleanup.unsubscribe();
                    this.staged.update(current => {
                        const updated = new Set(current);
                        updated.delete(id);
                        return updated;
                    });
                }),
            )
            .subscribe({ error: () => this.toast.error(this.translate.instant('NOTIFICATIONS.MARK_READ_ERROR')) });
    }
}
