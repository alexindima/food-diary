import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import type { WebPushSubscriptionItem } from '../../../../../shared/notifications/notification.service';
import type { ConnectedDeviceViewModel } from '../../../lib/user-manage.types';
import { UserManageConnectedDevicesComponent } from './user-manage-connected-devices';

let fixture: ComponentFixture<UserManageConnectedDevicesComponent>;
let component: UserManageConnectedDevicesComponent;

describe('UserManageConnectedDevicesComponent state', () => {
    it.each([
        [null, 'desktop_windows'],
        ['Firefox Android', 'smartphone'],
    ])('identifies %s and ignores removal when another request is active', async (userAgent, icon) => {
        const device = createConnectedDeviceItem();
        const subscription = { ...device.subscription, userAgent };
        await createComponentAsync({ items: [{ ...device, subscription }] });
        fixture.componentRef.setInput('removingEndpoint', 'other');
        fixture.detectChanges();
        expect(component['rows']()[0]?.icon).toBe(icon);
        component['requestRemoval'](subscription);
        expect(component['confirming']()).toBeNull();
    });

    it('derives loading, empty, and content states from inputs', async () => {
        await createComponentAsync({ isLoading: true, items: [] });

        expect(component['state']()).toBe('loading');

        fixture.componentRef.setInput('isLoading', false);
        fixture.detectChanges();
        expect(component['state']()).toBe('empty');

        fixture.componentRef.setInput('items', [createConnectedDeviceItem()]);
        fixture.detectChanges();
        expect(component['state']()).toBe('content');
    });
});

type ConnectedDevicesInputs = {
    isLoading: boolean;
    items: ConnectedDeviceViewModel[];
};

async function createComponentAsync(overrides: Partial<ConnectedDevicesInputs> = {}): Promise<void> {
    await TestBed.configureTestingModule({
        imports: [UserManageConnectedDevicesComponent],
        providers: [provideTranslateTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(UserManageConnectedDevicesComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('isLoading', overrides.isLoading ?? false);
    fixture.componentRef.setInput('items', overrides.items ?? []);
    fixture.componentRef.setInput('pushNotificationsBusy', false);
    fixture.componentRef.setInput('removingEndpoint', null);
    fixture.detectChanges();
}

function createConnectedDeviceItem(): ConnectedDeviceViewModel {
    const subscription: WebPushSubscriptionItem = {
        endpoint: 'https://push.example/subscription',
        revision: 'snapshot',
        endpointHost: 'push.example',
        expirationTimeUtc: null,
        locale: 'en',
        userAgent: 'Test Browser',
        createdAtUtc: '2026-05-15T12:00:00Z',
        updatedAtUtc: null,
    };

    return {
        subscription,
        label: 'push.example',
        meta: 'Test Browser',
        isCurrent: true,
    };
}
