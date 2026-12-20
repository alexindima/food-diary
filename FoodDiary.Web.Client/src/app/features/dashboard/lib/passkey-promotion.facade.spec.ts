import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom, of, Subject, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PasskeysService } from '../../../shared/api/passkeys.service';
import type { PasskeyProof } from '../../../shared/auth/passkey.data';
import { PasskeyBrowserService } from '../../../shared/auth/passkey-browser.service';
import { PasskeyOfferService } from '../../../shared/auth/passkey-offer.service';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { PwaInstallPromotionService } from '../../../shared/service-worker/pwa-install-promotion.service';
import { PasskeyPromotionFacade } from './passkey-promotion.facade';

const owner = entityId<'user'>('owner');
const proof = { state: 'attempt', credentialJson: '{}' };
const api = {
    list: vi.fn(),
    beginRegistration: vi.fn(),
    register: vi.fn(),
};
const browser = {
    isSupported: vi.fn(),
    registerAsync: vi.fn<(options: unknown, signal: AbortSignal) => Promise<PasskeyProof>>(),
};
const deferForCurrentVisit = vi.fn();
let offer: PasskeyOfferService;
let promotion: PasskeyPromotionFacade;

beforeEach(() => {
    localStorage.clear();
    vi.resetAllMocks();
    api.list.mockReturnValue(of([]));
    api.beginRegistration.mockReturnValue(of({ state: 'attempt', optionsJson: '{}' }));
    api.register.mockReturnValue(of(undefined));
    browser.isSupported.mockReturnValue(true);
    browser.registerAsync.mockResolvedValue(proof);
    TestBed.configureTestingModule({
        providers: [
            PasskeyPromotionFacade,
            { provide: PasskeysService, useValue: api },
            { provide: PasskeyBrowserService, useValue: browser },
            { provide: PwaInstallPromotionService, useValue: { deferForCurrentVisit } },
            { provide: TranslateService, useValue: { instant: (): string => 'My passkey' } },
        ],
    });
    offer = TestBed.inject(PasskeyOfferService);
    promotion = TestBed.inject(PasskeyPromotionFacade);
    offer.recordSignIn(owner, 'registration');
});

afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
});

function repeatLogin(): void {
    offer.recordSignIn(owner, Date.now());
    TestBed.tick();
}

describe('Dashboard passkey invitation', () => {
    it('does not check keys on the first login or when WebAuthn is unavailable', () => {
        TestBed.tick();
        expect(api.list).not.toHaveBeenCalled();
        browser.isSupported.mockReturnValue(false);
        repeatLogin();
        expect(api.list).not.toHaveBeenCalled();
        expect(offer.candidate()).toBeNull();
        expect(deferForCurrentVisit).not.toHaveBeenCalled();
    });

    it('stays silent for existing keys or failed checks without deferring install', () => {
        api.list.mockReturnValueOnce(of([{ id: 'key' }])).mockReturnValueOnce(throwError(() => new Error('offline')));
        repeatLogin();
        expect(offer.candidate()).toBeNull();
        repeatLogin();
        expect(offer.candidate()).toBeNull();
        expect(api.list).toHaveBeenCalledTimes(2);
        expect(deferForCurrentVisit).not.toHaveBeenCalled();
        expect(promotion.status()).toBe('hidden');
    });

    it('waits for the key list and an explicit click, avoids double registration and confirms success inline', async () => {
        const list = new Subject<unknown[]>();
        api.list.mockReturnValue(list);
        repeatLogin();
        expect(promotion.status()).toBe('hidden');
        list.next([]);
        expect(promotion.status()).toBe('ready');
        expect(deferForCurrentVisit).toHaveBeenCalledTimes(1);
        expect(browser.registerAsync).not.toHaveBeenCalled();
        expect(api.beginRegistration).not.toHaveBeenCalled();
        promotion.create();
        promotion.create();
        expect(promotion.status()).toBe('creating');
        await vi.waitFor(() => {
            expect(promotion.status()).toBe('success');
        });
        expect(browser.registerAsync).toHaveBeenCalledTimes(1);
        expect(api.register).toHaveBeenCalledExactlyOnceWith(proof, 'My passkey');
        promotion.closeSuccess();
        expect(offer.candidate()).toBeNull();
    });

    it('lets the user retry after cancelling or failing and hides on server expiry', async () => {
        browser.registerAsync.mockRejectedValueOnce({ name: 'NotAllowedError' }).mockRejectedValueOnce(new Error('failed'));
        repeatLogin();
        promotion.create();
        await vi.waitFor(() => {
            expect(promotion.status()).toBe('cancelled');
        });
        promotion.create();
        await vi.waitFor(() => {
            expect(promotion.status()).toBe('error');
        });
        expect(api.register).not.toHaveBeenCalled();
        api.beginRegistration.mockReturnValue(throwError(() => ({ error: { error: 'Authentication.PasskeyReauthenticationRequired' } })));
        promotion.create();
        expect(offer.candidate()).toBeNull();
    });

    it.each(['snooze', 'dismissPermanently'] as const)('respects %s on the next login', action => {
        repeatLogin();
        promotion[action]();
        expect(offer.candidate()).toBeNull();
        repeatLogin();
        expect(promotion.status()).toBe('hidden');
        expect(api.list).toHaveBeenCalledTimes(1);
    });
});

describe('Dashboard passkey invitation lifetime', () => {
    it.each(['keys', 'offline'])('ignores late %s from the previous login before the dashboard refreshes', outcome => {
        const pending = new Subject<unknown[]>();
        api.list.mockReturnValueOnce(pending);
        repeatLogin();
        offer.recordSignIn(owner, Date.now());
        const replacement = offer.candidate();
        expect(replacement).not.toBeNull();
        if (outcome === 'keys') {
            pending.next([]);
        } else {
            pending.error(new Error('offline'));
        }
        expect(offer.candidate()).toBe(replacement);
        expect(deferForCurrentVisit).not.toHaveBeenCalled();
        expect(promotion.status()).toBe('hidden');
    });

    it('clears the offer when its dashboard goes away and does not nag after an ignored invitation', () => {
        repeatLogin();
        expect(promotion.status()).toBe('ready');
        TestBed.resetTestingModule();
        expect(offer.candidate()).toBeNull();
        const nextOffer = TestBed.inject(PasskeyOfferService);
        nextOffer.recordSignIn(owner, Date.now());
        expect(nextOffer.candidate()).toBeNull();
    });

    it('does not request options at the expiry boundary even if the browser delayed the timer', () => {
        repeatLogin();
        const candidate = offer.candidate();
        if (candidate === null) {
            throw new Error('Expected an invitation');
        }
        const now = vi.spyOn(Date, 'now').mockReturnValue(candidate.expiresAt);
        try {
            promotion.create();
            expect(offer.candidate()).toBeNull();
            expect(api.beginRegistration).not.toHaveBeenCalled();
        } finally {
            now.mockRestore();
        }
    });

    it('ignores an options error after sign-out without changing the next dashboard', () => {
        const options = new Subject<unknown>();
        api.beginRegistration.mockReturnValueOnce(options);
        repeatLogin();
        promotion.create();
        offer.clear();
        options.error(new Error('offline'));
        TestBed.tick();
        expect(promotion.status()).toBe('hidden');
        expect(browser.registerAsync).not.toHaveBeenCalled();
    });

    it('aborts pending browser UI when this session ends and never submits a stale proof', async () => {
        const pending = new Subject<PasskeyProof>();
        const result = firstValueFrom(pending);
        browser.registerAsync.mockReturnValue(result);
        repeatLogin();
        promotion.create();
        offer.clear();
        TestBed.tick();
        expect(browser.registerAsync.mock.calls[0]?.[1].aborted).toBe(true);
        pending.next(proof);
        await result;
        expect(api.register).not.toHaveBeenCalled();
        expect(promotion.status()).toBe('hidden');
    });
});
