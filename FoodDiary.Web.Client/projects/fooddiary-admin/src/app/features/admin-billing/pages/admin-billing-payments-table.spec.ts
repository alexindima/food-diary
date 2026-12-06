import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { provideAdminTranslateTesting } from '../../../../testing/admin-translate-testing';
import { adminId, adminUtcInstant } from '../../../shared/models/semantics/admin-meaning';
import { createAdminBillingTables } from '../lib/admin-billing-tables';
import type { AdminBillingPaymentViewModel } from '../models/admin-billing-view.models';
import { AdminBillingPaymentsTableComponent } from './admin-billing-payments-table';

const METADATA_JSON = '{"source":"stripe"}';

const payment: AdminBillingPaymentViewModel = {
    id: adminId<'billing-payment'>('payment-1'),
    userId: adminId<'user'>('user-1'),
    userEmail: 'payer@example.com',
    billingSubscriptionId: adminId<'billing-subscription'>('subscription-1'),
    provider: 'Stripe',
    externalPaymentId: 'pi_123',
    externalCustomerId: 'cus_123',
    externalSubscriptionId: 'sub_123',
    externalPaymentMethodId: 'pm_123',
    externalPriceId: 'price_123',
    plan: 'Premium',
    status: 'Paid',
    kind: 'Invoice',
    amount: 1299,
    currency: 'USD',
    currentPeriodStartUtc: adminUtcInstant('2026-01-01T00:00:00Z'),
    currentPeriodEndUtc: adminUtcInstant('2026-02-01T00:00:00Z'),
    webhookEventId: adminId<'billing-webhook-event'>('webhook-1'),
    providerMetadataJson: METADATA_JSON,
    createdOnUtc: adminUtcInstant('2026-01-05T00:00:00Z'),
    modifiedOnUtc: null,
    createdText: 'Jan 5, 2026',
    amountText: '$12.99',
    externalPaymentIdText: 'pi_123',
    externalCustomerIdText: 'cus_123',
    webhookEventIdText: 'webhook-1',
};

function createComponent(items: AdminBillingPaymentViewModel[]): ComponentFixture<AdminBillingPaymentsTableComponent> {
    const fixture = TestBed.createComponent(AdminBillingPaymentsTableComponent);
    fixture.componentRef.setInput('items', items);
    const tables = TestBed.runInInjectionContext(() => createAdminBillingTables(vi.fn()));
    fixture.componentRef.setInput('table', tables.payments);
    fixture.detectChanges();
    return fixture;
}

function host(fixture: ComponentFixture<AdminBillingPaymentsTableComponent>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
}

function requireMetadataButton(fixture: ComponentFixture<AdminBillingPaymentsTableComponent>): HTMLButtonElement {
    const button = host(fixture).querySelector<HTMLButtonElement>('tbody button');

    if (button === null) {
        throw new Error('Expected metadata button to exist.');
    }

    return button;
}

describe('AdminBillingPaymentsTableComponent', () => {
    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [AdminBillingPaymentsTableComponent],
            providers: [provideRouter([]), provideAdminTranslateTesting()],
        }).compileComponents();
    });

    it('renders payment rows and emits metadata payload', () => {
        const fixture = createComponent([payment]);
        const metadataSpy = vi.fn();
        fixture.componentInstance.metadataOpen.subscribe(metadataSpy);

        host(fixture).querySelector<HTMLButtonElement>('tbody button')?.click();

        expect(host(fixture).textContent).toContain('payer@example.com');
        expect(host(fixture).textContent).toContain('$12.99');
        expect(metadataSpy).toHaveBeenCalledWith(METADATA_JSON);
    });

    it('renders empty state and disables metadata when payload is missing', () => {
        const fixture = createComponent([]);
        expect(host(fixture).textContent).toContain('No payments found.');

        const disabledFixture = createComponent([{ ...payment, providerMetadataJson: null }]);
        expect(requireMetadataButton(disabledFixture).disabled).toBe(true);
    });
});
