import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { provideAdminTranslateTesting } from '../../../../testing/admin-translate-testing';
import { adminId, adminUtcInstant } from '../../../shared/models/semantics/admin-meaning';
import { createAdminBillingTables } from '../lib/admin-billing-tables';
import type { AdminBillingWebhookEventViewModel } from '../models/admin-billing-view.models';
import { AdminBillingWebhooksTableComponent } from './admin-billing-webhooks-table';

const PAYLOAD_JSON = '{"event":"invoice.paid"}';

const webhookEvent: AdminBillingWebhookEventViewModel = {
    id: adminId<'billing-webhook-event'>('webhook-1'),
    provider: 'Stripe',
    eventId: 'evt_123',
    eventType: 'invoice.paid',
    externalObjectId: 'in_123',
    status: 'Processed',
    processedAtUtc: adminUtcInstant('2026-01-05T00:00:00Z'),
    payloadJson: PAYLOAD_JSON,
    errorMessage: null,
    createdOnUtc: adminUtcInstant('2026-01-05T00:00:00Z'),
    modifiedOnUtc: null,
    processedText: 'Jan 5, 2026',
    eventIdText: 'evt_123',
    externalObjectIdText: 'in_123',
};

function createComponent(items: AdminBillingWebhookEventViewModel[]): ComponentFixture<AdminBillingWebhooksTableComponent> {
    const fixture = TestBed.createComponent(AdminBillingWebhooksTableComponent);
    fixture.componentRef.setInput('items', items);
    const tables = TestBed.runInInjectionContext(() => createAdminBillingTables(vi.fn()));
    fixture.componentRef.setInput('table', tables['webhook-events']);
    fixture.detectChanges();
    return fixture;
}

function host(fixture: ComponentFixture<AdminBillingWebhooksTableComponent>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
}

function requireMetadataButton(fixture: ComponentFixture<AdminBillingWebhooksTableComponent>): HTMLButtonElement {
    const button = host(fixture).querySelector<HTMLButtonElement>('tbody button');

    if (button === null) {
        throw new Error('Expected metadata button to exist.');
    }

    return button;
}

describe('AdminBillingWebhooksTableComponent', () => {
    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [AdminBillingWebhooksTableComponent],
            providers: [provideRouter([]), provideAdminTranslateTesting()],
        }).compileComponents();
    });

    it('renders webhook rows and emits payload metadata', () => {
        const fixture = createComponent([webhookEvent]);
        const metadataSpy = vi.fn();
        fixture.componentInstance.metadataOpen.subscribe(metadataSpy);

        host(fixture).querySelector<HTMLButtonElement>('tbody button')?.click();

        expect(host(fixture).textContent).toContain('invoice.paid');
        expect(host(fixture).textContent).toContain('in_123');
        expect(host(fixture).textContent).toContain('-');
        expect(metadataSpy).toHaveBeenCalledWith(PAYLOAD_JSON);
    });

    it('renders empty state and disables metadata when payload is missing', () => {
        const emptyFixture = createComponent([]);
        expect(host(emptyFixture).textContent).toContain('No webhook events found.');

        const disabledFixture = createComponent([{ ...webhookEvent, payloadJson: null, errorMessage: 'Invalid signature' }]);
        expect(host(disabledFixture).textContent).toContain('Invalid signature');
        expect(requireMetadataButton(disabledFixture).disabled).toBe(true);
    });
});
