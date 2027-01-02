import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { FdUiCardComponent } from 'fd-ui-kit';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { PasskeysService } from '../../../../shared/api/passkeys.service';
import { PasskeyBrowserService } from '../../../../shared/auth/passkey-browser.service';
import { PasskeyOfferService } from '../../../../shared/auth/passkey-offer.service';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { PwaInstallPromotionService } from '../../../../shared/service-worker/pwa-install-promotion.service';
import { PasskeyPromotionFacade } from '../../lib/passkey-promotion.facade';
import { DashboardPasskeyPromotionComponent } from './dashboard-passkey-promotion';

type PromotionState = ReturnType<PasskeyPromotionFacade['status']>;
const status = signal<PromotionState>('hidden');
const promotion = { status, create: vi.fn(), snooze: vi.fn(), dismissPermanently: vi.fn(), closeSuccess: vi.fn() };

it('removes the invitation when the user postpones it and keeps installation deferred for this visit', () => {
    const deferForCurrentVisit = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            { provide: PasskeyBrowserService, useValue: { isSupported: vi.fn().mockReturnValue(true) } },
            { provide: PasskeysService, useValue: { list: vi.fn().mockReturnValue(of([])) } },
            { provide: PwaInstallPromotionService, useValue: { deferForCurrentVisit } },
        ],
    });
    const offer = TestBed.inject(PasskeyOfferService);
    const user = entityId<'user'>('dashboard-promotion');
    try {
        offer.recordSignIn(user, 'registration');
        offer.recordSignIn(user, Date.now());
        const fixture = TestBed.createComponent(DashboardPasskeyPromotionComponent);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        button(host, 'snooze').click();
        fixture.detectChanges();
        expect(host.querySelector('fd-ui-card')).toBeNull();
        expect(offer.candidate()).toBeNull();
        expect(deferForCurrentVisit).toHaveBeenCalledOnce();
    } finally {
        localStorage.removeItem(`fd-passkey-promotion-v1:${user}`);
    }
});

function button(host: HTMLElement, name: string): HTMLButtonElement {
    const control = host.querySelector(`[data-testid="passkey-promotion-${name}"] button`);
    if (!(control instanceof HTMLButtonElement)) {
        throw new Error(`Missing passkey promotion button: ${name}`);
    }
    return control;
}

describe('Dashboard passkey promotion', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        status.set('hidden');
        TestBed.configureTestingModule({ providers: [provideTranslateTesting()] }).overrideComponent(DashboardPasskeyPromotionComponent, {
            set: { providers: [{ provide: PasskeyPromotionFacade, useValue: promotion }] },
        });
    });
    it('leaves no card until eligible and requires a user action to create a passkey', () => {
        const fixture = TestBed.createComponent(DashboardPasskeyPromotionComponent);
        const host = fixture.nativeElement as HTMLElement;
        fixture.detectChanges();
        expect(host.childElementCount).toBe(0);
        status.set('ready');
        fixture.detectChanges();
        const card = fixture.debugElement.query(By.directive(FdUiCardComponent)).injector.get(FdUiCardComponent);
        expect(card.layout()).toBe('stack');
        expect(card.density()).toBe('compact');
        expect(host.querySelector('[role="region"] h2')?.textContent).toContain('DASHBOARD.PASSKEY_PROMOTION.TITLE');
        expect(host.querySelector('[role="dialog"]')).toBeNull();
        expect(promotion.create).not.toHaveBeenCalled();
        const create = button(host, 'create');
        expect(create.getAttribute('aria-describedby')).toBe('passkey-promotion-hint');
        expect(host.querySelector('#passkey-promotion-hint')?.textContent).toContain('DASHBOARD.PASSKEY_PROMOTION.HINT');
        expect(create.type).toBe('button');
        create.click();
        expect(promotion.create).toHaveBeenCalledOnce();
        status.set('creating');
        fixture.detectChanges();
        expect(host.querySelector('[role="region"]')?.hasAttribute('aria-busy')).toBe(false);
        expect(create.getAttribute('aria-busy')).toBe('true');
        for (const action of ['create', 'snooze', 'dismiss']) {
            const control = button(host, action);
            expect(control.disabled).toBe(true);
            control.click();
        }
        expect(promotion.create).toHaveBeenCalledOnce();
        expect(promotion.snooze).not.toHaveBeenCalled();
        expect(promotion.dismissPermanently).not.toHaveBeenCalled();
    });

    it.each(['snooze', 'dismiss'])('keeps %s separate from the other dismissal option and enrollment', action => {
        status.set('ready');
        const fixture = TestBed.createComponent(DashboardPasskeyPromotionComponent);
        fixture.detectChanges();
        button(fixture.nativeElement as HTMLElement, action).click();
        expect(promotion.snooze).toHaveBeenCalledTimes(action === 'snooze' ? 1 : 0);
        expect(promotion.dismissPermanently).toHaveBeenCalledTimes(action === 'dismiss' ? 1 : 0);
        expect(promotion.create).not.toHaveBeenCalled();
    });

    it.each(['cancelled', 'error'] as const)('announces %s with a manual retry', state => {
        status.set(state);
        const fixture = TestBed.createComponent(DashboardPasskeyPromotionComponent);
        const host = fixture.nativeElement as HTMLElement;
        fixture.detectChanges();
        expect(host.querySelector('[role="status"]')?.textContent).toContain(`DASHBOARD.PASSKEY_PROMOTION.${state.toUpperCase()}`);
        const retry = button(host, 'create');
        expect(retry.textContent).toContain('ERRORS.RETRY');
        expect(promotion.create).not.toHaveBeenCalled();
        retry.click();
        expect(promotion.create).toHaveBeenCalledOnce();
    });

    it('replaces the offer with an announced confirmation and a labelled close button', () => {
        status.set('creating');
        const fixture = TestBed.createComponent(DashboardPasskeyPromotionComponent);
        const host = fixture.nativeElement as HTMLElement;
        fixture.detectChanges();
        const announcement = host.querySelector('[role="status"]');
        status.set('success');
        fixture.detectChanges();
        expect(announcement?.textContent).toContain('DASHBOARD.PASSKEY_PROMOTION.SUCCESS');
        expect(host.querySelectorAll('button')).toHaveLength(1);
        const close = button(host, 'close');
        expect(close.getAttribute('aria-label')).toBe('COMMON.CLOSE');
        close.click();
        expect(promotion.closeSuccess).toHaveBeenCalledOnce();
    });
});
