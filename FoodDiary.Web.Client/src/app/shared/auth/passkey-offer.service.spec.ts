import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { entityId } from '../models/semantics/entity-id';
import { BrowserStorageService } from '../platform/browser-storage.service';
import { PasskeyOfferService } from './passkey-offer.service';

const OWNER = entityId<'user'>('owner');
const OTHER = entityId<'user'>('other');
const TEN_MINUTES = 600_000;
const THIRTY_DAYS = 2_592_000_000;
let offer: PasskeyOfferService;

beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    offer = TestBed.inject(PasskeyOfferService);
});

afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
    vi.useRealTimers();
});

describe('Passkey offer eligibility', () => {
    it('waits for a repeat sign-in of the same account in this browser and forgets it at reload', () => {
        offer.recordSignIn(OWNER, Date.now());
        expect(offer.candidate()).toBeNull();
        offer.recordSignIn(OTHER, Date.now());
        expect(offer.candidate()).toBeNull();
        offer.recordSignIn(OWNER, Date.now());
        expect(offer.candidate()).not.toBeNull();
        TestBed.resetTestingModule();
        offer = TestBed.inject(PasskeyOfferService);
        expect(offer.candidate()).toBeNull();
        offer.recordSignIn(OWNER, 'registration');
        expect(offer.candidate()).toBeNull();
    });

    it('expires ten minutes from the login request even when it took time to complete', () => {
        offer.recordSignIn(OWNER, 'registration');
        offer.recordSignIn(OWNER, Date.now() - TEN_MINUTES);
        expect(offer.candidate()).toBeNull();
        offer.recordSignIn(OWNER, Date.now() - TEN_MINUTES + 1);
        expect(offer.candidate()).not.toBeNull();
        vi.advanceTimersByTime(1);
        expect(offer.candidate()).toBeNull();
    });

    it('keeps an opt-out scoped to one account and does not overwrite a permanent choice', () => {
        offer.recordSignIn(OWNER, 'registration');
        offer.recordSignIn(OWNER, Date.now());
        offer.rememberChoice(true);
        offer.rememberChoice();
        vi.setSystemTime(Date.now() + THIRTY_DAYS);
        offer.recordSignIn(OWNER, Date.now());
        expect(offer.candidate()).toBeNull();
        offer.recordSignIn(OTHER, 'registration');
        offer.recordSignIn(OTHER, Date.now());
        expect(offer.candidate()).not.toBeNull();
    });

    it('requires a new login after the thirty-day pause', () => {
        offer.recordSignIn(OWNER, 'registration');
        offer.recordSignIn(OWNER, Date.now());
        offer.rememberChoice();
        offer.clear();
        vi.setSystemTime(Date.now() + THIRTY_DAYS - 1);
        offer.recordSignIn(OWNER, Date.now());
        expect(offer.candidate()).toBeNull();
        vi.advanceTimersByTime(1);
        expect(offer.candidate()).toBeNull();
        offer.recordSignIn(OWNER, Date.now());
        expect(offer.candidate()).not.toBeNull();
    });

    it('stays silent if browser storage is unavailable', () => {
        vi.spyOn(TestBed.inject(BrowserStorageService), 'getItem').mockReturnValue(null);
        offer.recordSignIn(OWNER, Date.now());
        offer.recordSignIn(OWNER, Date.now());
        expect(offer.candidate()).toBeNull();
    });
});
