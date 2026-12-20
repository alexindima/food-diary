import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { PasskeyPromotionFacade } from '../../lib/passkey-promotion.facade';
import { DashboardPasskeyPromotionComponent } from './dashboard-passkey-promotion';

type PromotionState = ReturnType<PasskeyPromotionFacade['status']>;
const status = signal<PromotionState>('hidden');
const promotion = { status, create: vi.fn(), snooze: vi.fn(), dismissPermanently: vi.fn(), closeSuccess: vi.fn() };

beforeEach(() => {
    vi.clearAllMocks();
    status.set('hidden');
    TestBed.configureTestingModule({ providers: [provideTranslateTesting()] }).overrideComponent(DashboardPasskeyPromotionComponent, {
        set: { providers: [{ provide: PasskeyPromotionFacade, useValue: promotion }] },
    });
});

function button(host: HTMLElement, name: string): HTMLButtonElement {
    const control = host.querySelector(`[data-testid="passkey-promotion-${name}"] button`);
    if (!(control instanceof HTMLButtonElement)) {
        throw new Error(`Missing passkey promotion button: ${name}`);
    }
    return control;
}

describe('Dashboard passkey promotion', () => {
    it('leaves no card until eligible and requires a user action to create a passkey', () => {
        const fixture = TestBed.createComponent(DashboardPasskeyPromotionComponent);
        const host = fixture.nativeElement as HTMLElement;
        fixture.detectChanges();
        expect(host.childElementCount).toBe(0);
        status.set('ready');
        fixture.detectChanges();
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
