import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import type { PremiumPlanCardViewModel } from '../../premium-access/premium-access-lib/premium-access.types';
import { buildPremiumPlanCards } from '../../premium-access/premium-access-lib/premium-access-view.mapper';
import { PremiumPlansCardComponent } from './premium-plans-card';

describe('PremiumPlansCardComponent', () => {
    it('shows provider choices when at least one card has multiple providers', () => {
        const { component, fixture } = setupComponent([createPlanCard({ providerCount: 2 })]);
        const host = fixture.nativeElement as HTMLElement;

        expect(component['showProviderChoices']()).toBe(true);
        expect(host.querySelector('fd-ui-select')).toBeInstanceOf(HTMLElement);
        expect(host.querySelectorAll('[data-testid="premium-checkout"] button')).toHaveLength(1);
        const button = host.querySelector('[data-testid="premium-checkout"] button');
        fixture.componentRef.setInput('loading', 'refreshing');
        fixture.detectChanges();
        expect(host.querySelector('[data-testid="premium-checkout"] button')).toBe(button);
        expect(host.querySelector('fd-ui-loader')).toBeNull();
    });

    it('disables checkout actions while any plan card is loading', () => {
        const { component } = setupComponent([
            createPlanCard({ plan: 'monthly', isLoading: false }),
            createPlanCard({ plan: 'yearly', isLoading: true }),
        ]);

        expect(component['checkoutDisabled']()).toBe(true);
    });

    it('shows the currency once with the amount and the recurring period separately', () => {
        const { fixture } = setupComponent(buildPremiumPlanCards(['paddle'], null));
        fixture.componentRef.setInput('prices', {
            monthly: { formattedTotal: '€9.49', currencyCode: 'EUR' },
            yearly: { formattedTotal: '79.90', currencyCode: 'EUR' },
        });
        fixture.detectChanges();
        const prices = (fixture.nativeElement as HTMLElement).querySelectorAll('fd-premium-plan-price');
        expect(requiredItem(prices, 0).textContent).toContain('€9.49');
        expect(requiredItem(prices, 0).textContent).not.toContain('EUR');
        expect(requiredItem(prices, 0).textContent).toContain('PREMIUM_PAGE.PLANS.PRICE_MONTHLY_PERIOD');
        expect(requiredItem(prices, 1).textContent).toContain('79.90\u00A0EUR');
        expect(requiredItem(prices, 1).textContent).toContain('PREMIUM_PAGE.PLANS.PRICE_YEARLY_PERIOD');
        expect((fixture.nativeElement as HTMLElement).querySelector('.price__saving')).toBeNull();
    });

    it('announces loading without inventing a price and offers retry when prices are unavailable', () => {
        const { component, fixture } = setupComponent(buildPremiumPlanCards(['paddle'], null));
        fixture.componentRef.setInput('pricesLoading', true);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('[role="status"]')?.getAttribute('aria-busy')).toBe('true');
        expect(host.textContent).toContain('PREMIUM_PAGE.PLANS.PRICE_LOADING');
        expect(host.querySelector('strong')).toBeNull();

        fixture.componentRef.setInput('pricesLoading', false);
        fixture.componentRef.setInput('pricesUnavailable', true);
        fixture.detectChanges();
        const retry = vi.fn();
        component.retryPrices.subscribe(retry);
        Array.from(host.querySelectorAll<HTMLButtonElement>('button'))
            .find(button => button.textContent.includes('PREMIUM_PAGE.PLANS.PRICE_RETRY'))
            ?.click();
        expect(host.textContent).toContain('PREMIUM_PAGE.PLANS.PRICE_UNAVAILABLE');
        expect(retry).toHaveBeenCalledOnce();
    });

    it('shows the Stars amount outside the purchase button and keeps the monthly Stars checkout action', () => {
        const starsPrice = 500;
        const { component, fixture } = setupComponent(buildPremiumPlanCards(['TelegramStars'], null));
        fixture.componentRef.setInput('starsPrice', starsPrice);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const checkout = vi.fn();
        component.checkout.subscribe(checkout);
        const button = requireButton(host, '[data-testid="premium-checkout"] button');

        expect(host.querySelector('fd-premium-plan-price strong')?.textContent).toBe(String(starsPrice));
        expect(button.textContent).toContain('PREMIUM_PAGE.STARS.SUBSCRIBE');
        expect(button.textContent).not.toContain(String(starsPrice));
        button.click();
        expect(checkout).toHaveBeenCalledWith({ plan: 'monthly', provider: 'TelegramStars' });
    });
});

const PRICES = {
    monthly: { formattedTotal: '$8.00', currencyCode: 'USD', totalMinor: 800 },
    yearly: { formattedTotal: '$80.00', currencyCode: 'USD', totalMinor: 8000 },
};

describe('Premium checkout selection', () => {
    it('keeps the first-load skeleton inert and shows a single checkout after loading', () => {
        const { fixture } = setupComponent([]);
        fixture.componentRef.setInput('loading', 'initial');
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('fd-skeleton')).toBeInstanceOf(HTMLElement);
        expect(host.querySelector('button')).toBeNull();
        fixture.componentRef.setInput('cards', buildPremiumPlanCards(['paddle'], null));
        fixture.componentRef.setInput('loading', 'idle');
        fixture.detectChanges();
        expect(host.querySelector('fd-skeleton')).toBeNull();
        expect(host.querySelectorAll('[data-testid="premium-checkout"] button')).toHaveLength(1);
    });

    it('compares both prices and starts checkout only for the selected plan', () => {
        const { component, fixture } = setupComponent(buildPremiumPlanCards(['paddle'], null));
        const checkout = vi.fn();
        component.checkout.subscribe(checkout);
        fixture.componentRef.setInput('prices', PRICES);
        fixture.componentRef.setInput('renewal', true);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const yearly = requireButton(host, '[data-plan="yearly"] button');
        const monthly = requireButton(host, '[data-plan="monthly"] button');
        const submit = requireButton(host, '[data-testid="premium-checkout"] button');
        expect(yearly.getAttribute('aria-pressed')).toBe('true');
        expect(yearly.textContent).toContain('−17%');
        expect(host.textContent).toContain('PREMIUM_PRICING.SAVINGS');
        expect(submit.textContent).toContain('PREMIUM_PRICING.RESUME_FOR');
        monthly.click();
        fixture.detectChanges();
        expect(checkout).not.toHaveBeenCalled();
        expect(monthly.getAttribute('aria-pressed')).toBe('true');
        expect(yearly.getAttribute('aria-pressed')).toBe('false');
        expect(host.textContent).not.toContain('PREMIUM_PRICING.SAVINGS');
        submit.click();
        expect(checkout).toHaveBeenCalledExactlyOnceWith({ plan: 'monthly', provider: 'paddle' });
    });

    it('isolates Paddle pricing from other providers and never offers a yearly Stars invoice', () => {
        const { component, fixture } = setupComponent(buildPremiumPlanCards(['Paddle', 'Stripe', 'TelegramStars'], null));
        const stars = 200;
        const checkout = vi.fn();
        component.checkout.subscribe(checkout);
        fixture.componentRef.setInput('prices', PRICES);
        fixture.componentRef.setInput('starsPrice', stars);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.textContent).toContain('$80.00');
        const selector = fixture.debugElement.query(By.css('fd-ui-select'));
        selector.triggerEventHandler('optionSelected', { value: 'Stripe' });
        fixture.detectChanges();
        expect(host.textContent).not.toContain('$80.00');
        expect(host.textContent).not.toContain('PREMIUM_PRICING.SAVINGS');
        requireButton(host, '[data-plan="yearly"] button').click();
        fixture.detectChanges();
        selector.triggerEventHandler('optionSelected', { value: 'TelegramStars' });
        fixture.detectChanges();
        expect(host.querySelector('[data-plan="yearly"]')).toBeNull();
        expect(host.textContent).toContain(String(stars));
        requireButton(host, '[data-testid="premium-checkout"] button').click();
        expect(checkout).toHaveBeenCalledExactlyOnceWith({ plan: 'monthly', provider: 'TelegramStars' });
        fixture.componentRef.setInput('cards', buildPremiumPlanCards(['Paddle'], null));
        fixture.detectChanges();
        expect(host.querySelector('fd-ui-select')).toBeNull();
        expect(host.textContent).toContain('$80.00');
    });
});

function requireButton(host: HTMLElement, selector: string): HTMLButtonElement {
    const button = host.querySelector(selector);
    if (!(button instanceof HTMLButtonElement)) {
        throw new Error(`Missing button ${selector}`);
    }
    return button;
}

function setupComponent(cards: PremiumPlanCardViewModel[]): {
    component: PremiumPlansCardComponent;
    fixture: ComponentFixture<PremiumPlansCardComponent>;
} {
    TestBed.configureTestingModule({
        imports: [PremiumPlansCardComponent],
        providers: [provideTranslateTesting()],
    });

    const fixture = TestBed.createComponent(PremiumPlansCardComponent);
    fixture.componentRef.setInput('cards', cards);
    fixture.detectChanges();

    return {
        component: fixture.componentInstance,
        fixture,
    };
}

function createPlanCard(
    options: { plan?: 'monthly' | 'yearly'; providerCount?: number; isLoading?: boolean } = {},
): PremiumPlanCardViewModel {
    const providerCount = options.providerCount ?? 1;

    return {
        plan: options.plan ?? 'monthly',
        titleKey: 'PREMIUM_PAGE.PLANS.MONTHLY_TITLE',
        descriptionKey: 'PREMIUM_PAGE.PLANS.MONTHLY_DESCRIPTION',
        actionKey: 'PREMIUM_PAGE.PLANS.MONTHLY_ACTION',
        kickerKey: null,
        isFeatured: false,
        isLoading: options.isLoading ?? false,
        providerOptions: Array.from({ length: providerCount }, (_, index) => ({
            provider: `provider-${index + 1}`,
            label: `Provider ${index + 1}`,
            actionKey: 'PREMIUM_PAGE.PLANS.PAY_WITH',
        })),
    };
}

it('explains why checkout is blocked during another operation', () => {
    const { fixture, component } = setupComponent([createPlanCard()]);
    const checkout = vi.fn();
    component.checkout.subscribe(checkout);
    const submit = requireButton(fixture.nativeElement as HTMLElement, '[data-testid="premium-checkout"] button');
    expect(submit.disabled).toBe(false);
    fixture.componentRef.setInput('checkoutBlocked', true);
    submit.click();
    expect(checkout).not.toHaveBeenCalled();
    fixture.detectChanges();
    expect(component['checkoutDisabled']()).toBe(true);
    expect(component['checkoutDisabledReasonKey']()).toBe('DISABLED_HINTS.OPERATION_BUSY');
});
