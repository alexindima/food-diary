import { HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { signal, type WritableSignal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { type Observable, of, Subject } from 'rxjs';
import { describe, expect, it, type Mock, vi } from 'vitest';

import { environment } from '../../../../../../environments/environment';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { AuthService } from '../../../../../services/auth.service';
import { parseLocalDateInputValue } from '../../../../../shared/lib/local-date.utils';
import { PrivacyConsentFacade } from '../../../../../shared/privacy/privacy-consent.facade';
import { WeeklyAnalysisInvitationService } from '../../../../../shared/privacy/weekly-analysis-invitation.service';
import type { PremiumPreviewData } from '../../../models/premium-features';
import { PremiumBenefitsCardComponent } from './premium-benefits-card';

type OpenPreview = (
    component: unknown,
    options: { data: PremiumPreviewData },
) => {
    afterClosed: () => Observable<undefined>;
    close: () => void;
};

type TrialFixture = {
    root: HTMLElement;
    card: ComponentFixture<PremiumBenefitsCardComponent>;
    consent: WritableSignal<ConsentState>;
    privacy: Subject<{ weeklyAnalysisAvailable: boolean }>;
    readPrivacy: Mock<() => Subject<{ weeklyAnalysisAvailable: boolean }>>;
    owner: WritableSignal<string | null>;
    http: HttpTestingController;
    open: Mock<OpenPreview>;
};

type ConsentState = { weeklyAnalysisAcceptedAtUtc?: string; weeklyAnalysisAvailable?: boolean } | null;
const historyUrl = `${environment.apiUrls.weeklyCheckIn}/analyses`;
const MINIMUM_DAYS = 4;
const EXTRA_DAYS = 2;

function showBenefits(trial = true, initial: ConsentState = null): TrialFixture {
    const consent = signal<ConsentState>(initial);
    const privacy = new Subject<{ weeklyAnalysisAvailable: boolean }>();
    const readPrivacy = vi.fn(() => privacy);
    const owner = signal<string | null>('tester');
    const open = vi.fn<OpenPreview>(() => ({ afterClosed: (): Observable<undefined> => of(undefined), close: vi.fn() }));
    TestBed.configureTestingModule({
        imports: [PremiumBenefitsCardComponent],
        providers: [
            provideTranslateTesting(),
            provideRouter([]),
            provideHttpClient(),
            provideHttpClientTesting(),
            { provide: FdUiDialogService, useValue: { open } },
            { provide: AuthService, useValue: { getUserId: owner } },
            { provide: PrivacyConsentFacade, useValue: { state: consent } },
            { provide: WeeklyAnalysisInvitationService, useValue: { account: owner, read: readPrivacy } },
        ],
    });
    const card = TestBed.createComponent(PremiumBenefitsCardComponent);
    card.componentRef.setInput('trialActive', trial);
    card.componentRef.setInput('accessActive', trial);
    card.componentRef.setInput('canTry', !trial);
    TestBed.tick();
    return {
        root: card.nativeElement as HTMLElement,
        card,
        consent,
        owner,
        privacy,
        readPrivacy,
        http: TestBed.inject(HttpTestingController),
        open,
    };
}

function readTrial(http: HttpTestingController): TestRequest {
    const history = http.expectOne(request => request.url === historyUrl);
    expect(history.request.method).toBe('GET');
    expect(parseLocalDateInputValue(history.request.params.get('weekStart'))?.getDay()).toBe(1);
    return history;
}

describe('Weekly analysis availability before a trial', () => {
    it('explains trial conditions before activation and only queries for a Food Diary trial', () => {
        const { card, root, http, readPrivacy } = showBenefits(false, { weeklyAnalysisAvailable: true });
        expect(readPrivacy).not.toHaveBeenCalled();
        expect(root.textContent).toContain('PREMIUM_PAGE.TRIAL_REPORT.OFFER');
        card.componentRef.setInput('canTry', false);
        card.componentRef.setInput('accessActive', true);
        TestBed.tick();
        expect(root.textContent).toContain('PREMIUM_PAGE.FEATURES.WEEK.HINT');
        http.verify();
    });

    it.each([true, false])('waits for weekly analysis availability (%s) before promoting it', async available => {
        const { root, card, privacy, readPrivacy, http } = showBenefits(false);
        expect(readPrivacy).toHaveBeenCalledOnce();
        expect(root.textContent).toContain('PREMIUM_PAGE.FEATURES.WEEK.BASIC_HINT');
        expect(root.textContent).not.toContain('PREMIUM_PAGE.TRIAL_REPORT.OFFER');
        privacy.next({ weeklyAnalysisAvailable: available });
        await card.whenStable();
        expect(root.textContent).toContain(available ? 'PREMIUM_PAGE.TRIAL_REPORT.OFFER' : 'PREMIUM_PAGE.FEATURES.WEEK.BASIC_HINT');
        http.verify();
    });

    it('keeps weekly summaries available without advertising a trial report on read failure', async () => {
        const { root, card, privacy, http } = showBenefits(false);
        privacy.error(new Error('Unavailable'));
        await card.whenStable();
        expect(root.textContent).toContain('PREMIUM_PAGE.FEATURES.WEEK.ACTION');
        expect(root.textContent).not.toContain('PREMIUM_PAGE.TRIAL_REPORT.OFFER');
        http.verify();
    });
});

describe('Premium trial preview eligibility', () => {
    it.each([
        ['disabled', 'DISABLED', false],
        ['unsupported', 'UNKNOWN', false],
        ['consent_required', 'CONSENT', true],
        ['trial', 'REQUIREMENTS', true],
    ] as const)('keeps the preview aligned with %s availability without a pending analysis', async (availability, hint, available) => {
        const { card, root, http, open } = showBenefits();
        readTrial(http).flush({ availability, trialLoggedDays: MINIMUM_DAYS, weeks: [] });
        await card.whenStable();
        expect(root.textContent).toContain(`PREMIUM_PAGE.TRIAL_REPORT.${hint}`);
        expect(root.querySelector('.meter')).toBeNull();
        const preview = root.querySelector<HTMLButtonElement>('fd-ui-button:not(.entry) button');
        expect(preview).toBeInstanceOf(HTMLButtonElement);
        preview?.click();
        expect(open).toHaveBeenCalledOnce();
        expect(open.mock.calls[0]?.[1].data.weeklyAnalysisAvailable).toBe(available);
        http.verify();
    });

    it.each([true, false])('cancels account lookups on sign-out with trial=%s', trial => {
        const { root, http, owner, privacy, readPrivacy } = showBenefits(trial);
        const progress = trial ? readTrial(http) : undefined;
        expect(privacy.observed).toBe(!trial);
        owner.set(null);
        TestBed.tick();
        if (trial) {
            expect(progress?.cancelled).toBe(true);
            expect(root.textContent).toContain('PREMIUM_PAGE.TRIAL_REPORT.UNKNOWN');
        } else {
            expect(privacy.observed).toBe(false);
            expect(readPrivacy).toHaveBeenCalledOnce();
            expect(root.textContent).toContain('PREMIUM_PAGE.FEATURES.WEEK.BASIC_HINT');
        }
        http.verify();
    });
});

describe('Premium trial review progress', () => {
    it.each([
        [0, 0, 'REQUIREMENTS'],
        [MINIMUM_DAYS, MINIMUM_DAYS - 1, 'REQUIREMENTS'],
        [MINIMUM_DAYS, MINIMUM_DAYS, 'COMPLETE'],
        [MINIMUM_DAYS + EXTRA_DAYS, MINIMUM_DAYS + 1, 'COMPLETE'],
    ] as const)('keeps %i logged dates distinct from %i comparable days', async (days, comparableDays, hint) => {
        const { card, root, http, readPrivacy } = showBenefits();
        expect(readPrivacy).not.toHaveBeenCalled();
        expect(root.querySelector('fd-premium-trial-report fd-skeleton')).toBeInstanceOf(HTMLElement);
        readTrial(http).flush({ availability: 'trial', trialLoggedDays: days, trial: { status: 'pending', comparableDays }, weeks: [] });
        await card.whenStable();
        expect(root.textContent).toContain(`PREMIUM_PAGE.TRIAL_REPORT.${hint}`);
        expect(root.textContent).toContain('PREMIUM_PAGE.TRIAL_REPORT.DAYS');
        expect(root.textContent).toContain('PREMIUM_PAGE.TRIAL_REPORT.COMPARABLE');
        expect(root.querySelectorAll('.meter > span')).toHaveLength(MINIMUM_DAYS);
        expect(root.querySelectorAll('.meter > .filled')).toHaveLength(Math.min(MINIMUM_DAYS, comparableDays));
        http.verify();
    });

    it.each([
        ['consent_required', MINIMUM_DAYS, 'CONSENT'],
        ['trial', undefined, 'REQUIREMENTS'],
        ['trial', MINIMUM_DAYS + 1, 'REQUIREMENTS'],
        ['trial', -1, 'REQUIREMENTS'],
    ] as const)('does not imply readiness for %s with a missing or invalid goal count %s', async (availability, comparableDays, hint) => {
        const { card, root, http } = showBenefits();
        readTrial(http).flush({ availability, trialLoggedDays: MINIMUM_DAYS, trial: { status: 'pending', comparableDays }, weeks: [] });
        await card.whenStable();
        expect(root.textContent).toContain(`PREMIUM_PAGE.TRIAL_REPORT.${hint}`);
        expect(root.textContent).toContain('PREMIUM_PAGE.TRIAL_REPORT.DAYS');
        expect(root.querySelector('.meter')).toBeNull();
        http.verify();
    });

    it('does not invent a zero count and refreshes on accepting the analysis invitation', async () => {
        const { card, root, consent, http } = showBenefits();
        readTrial(http).flush({ availability: 'consent_required', weeks: [], trialLoggedDays: null });
        await card.whenStable();
        expect(root.textContent).toContain('PREMIUM_PAGE.TRIAL_REPORT.CONSENT');
        expect(root.querySelector('.meter')).toBeNull();
        consent.set({ weeklyAnalysisAcceptedAtUtc: '2026-12-31T05:00:00Z' });
        TestBed.tick();
        readTrial(http).flush({ availability: 'trial', trialLoggedDays: 2, trial: { status: 'pending', comparableDays: 1 }, weeks: [] });
        await card.whenStable();
        expect(root.textContent).toContain('PREMIUM_PAGE.TRIAL_REPORT.REQUIREMENTS');
        expect(root.querySelectorAll('.meter > .filled')).toHaveLength(1);
        http.verify();
    });

    it('does not keep a result across accounts or treat failed lookups as zero', async () => {
        const { card, root, owner, http } = showBenefits();
        const stale = readTrial(http);
        owner.set('new-owner');
        TestBed.tick();
        expect(stale.cancelled).toBe(true);
        readTrial(http).flush(null, { status: HttpStatusCode.ServiceUnavailable, statusText: 'Service unavailable' });
        await card.whenStable();
        expect(root.textContent).toContain('PREMIUM_PAGE.TRIAL_REPORT.UNKNOWN');
        expect(root.querySelector('.meter')).toBeNull();
        http.verify();
    });
});
