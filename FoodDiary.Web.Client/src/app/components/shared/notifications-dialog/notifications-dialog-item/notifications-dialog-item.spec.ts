import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { decodeNotificationKind } from '../../../../shared/models/notification-kind';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import type { NotificationItem } from '../../../../shared/notifications/notification.service';
import type { NotificationViewModel } from '../notifications-dialog-lib/notifications-dialog.types';
import { NotificationsDialogItemComponent } from './notifications-dialog-item';

async function setupNotificationsDialogItemAsync(): Promise<ComponentFixture<NotificationsDialogItemComponent>> {
    await TestBed.configureTestingModule({
        imports: [NotificationsDialogItemComponent],
        providers: [provideTranslateTesting()],
    }).compileComponents();

    const fixture = TestBed.createComponent(NotificationsDialogItemComponent);
    fixture.componentRef.setInput('item', createNotificationViewModel());
    return fixture;
}

describe('NotificationsDialogItemComponent', () => {
    it('reads only after a deliberate left swipe and suppresses its compatibility click', async () => {
        const fixture = await setupNotificationsDialogItemAsync();
        fixture.detectChanges();
        const item = fixture.componentInstance;
        const opened = vi.fn();
        const swiped = vi.fn();
        item.notificationOpen.subscribe(opened);
        item.notificationSwipe.subscribe(swiped);
        const pointer = (clientX: number, clientY: number): PointerEvent =>
            new PointerEvent('pointermove', {
                pointerId: 1,
                isPrimary: true,
                pointerType: 'touch',
                clientX,
                clientY,
            });
        const startX = 150;
        const endX = 70;
        const scrollY = 100;
        item['move'](pointer(endX, 0));
        item['start'](new PointerEvent('pointerdown', { isPrimary: true, pointerType: 'mouse', pointerId: 1, clientX: startX }));
        item['finish'](pointer(endX, 0));
        item['start'](pointer(startX, 0));
        item['finish'](pointer(startX - 1, 0));
        item['start'](pointer(startX, 0));
        item['move'](pointer(startX - 1, 0));
        item['move'](pointer(startX, scrollY));
        item['finish'](pointer(endX, scrollY));
        item['start'](pointer(startX, 0));
        item['move'](pointer(endX, 0));
        item['cancel']();
        item['finish'](pointer(endX, 0));
        expect(swiped).not.toHaveBeenCalled();
        item['start'](pointer(startX, 0));
        item['finish'](pointer(endX, 0));
        item['open'](new MouseEvent('click', { detail: 1 }));
        expect(swiped).toHaveBeenCalledExactlyOnceWith(createNotificationViewModel().notification);
        expect(opened).not.toHaveBeenCalled();
        item['open'](new MouseEvent('click', { detail: 0 }));
        expect(opened).toHaveBeenCalledOnce();
    });

    it('emits notification when opened', async () => {
        const fixture = await setupNotificationsDialogItemAsync();
        const component = fixture.componentInstance;
        const openSpy = vi.fn<(notification: NotificationItem) => void>();
        component['notificationOpen'].subscribe(notification => {
            openSpy(notification);
        });
        fixture.detectChanges();

        const button = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.notifications-dialog__item');
        button?.click();

        expect(openSpy).toHaveBeenCalledWith(createNotificationViewModel().notification);
    });
});

function createNotificationViewModel(): NotificationViewModel {
    return {
        notification: {
            id: entityId<'notification'>('n1'),
            type: decodeNotificationKind('PasswordSetupSuggested'),
            title: 'Title',
            body: 'Body',
            targetUrl: '/profile',
            referenceId: 'ref',
            isRead: false,
            createdAtUtc: utcInstant('2026-05-17T00:00:00Z'),
        },
        icon: 'password',
        tone: 'amber',
        ariaLabel: 'Open notification',
        dateLabel: 'Today',
    };
}
