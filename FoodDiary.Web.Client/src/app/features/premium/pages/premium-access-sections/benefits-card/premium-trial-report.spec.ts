import { HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { signal, type WritableSignal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { describe, expect, it } from 'vitest';

import { environment } from '../../../../../../environments/environment';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { AuthService } from '../../../../../services/auth.service';
import { parseLocalDateInputValue } from '../../../../../shared/lib/local-date.utils';
import { PrivacyConsentFacade } from '../../../../../shared/privacy/privacy-consent.facade';
import { PremiumBenefitsCardComponent } from './premium-benefits-card';

type TrialFixture = {
    root: HTMLElement;
    card: ComponentFixture<PremiumBenefitsCardComponent>;
    consent: WritableSignal<{ weeklyAnalysisAcceptedAtUtc: string } | null>;
    owner: WritableSignal<string | null>;
    http: HttpTestingController;
};

const historyUrl = `${environment.apiUrls.weeklyCheckIn}/analyses`;
const MINIMUM_DAYS = 4;
const EXTRA_DAYS = 2;

function showBenefits(trial = true): TrialFixture {
    const consent = signal<{ weeklyAnalysisAcceptedAtUtc: string } | null>(null);
    const owner = signal<string | null>('tester');
    TestBed.configureTestingModule({
        imports: [PremiumBenefitsCardComponent],
        providers: [
            provideTranslateTesting(),
            provideRouter([]),
            provideHttpClient(),
            provideHttpClientTesting(),
            { provide: FdUiDialogService, useValue: {} },
            { provide: AuthService, useValue: { getUserId: owner } },
            { provide: PrivacyConsentFacade, useValue: { state: consent } },
        ],
    });
    const card = TestBed.createComponent(PremiumBenefitsCardComponent);
    card.componentRef.setInput('trialActive', trial);
    card.componentRef.setInput('accessActive', trial);
    card.componentRef.setInput('canTry', !trial);
    TestBed.tick();
    return { root: card.nativeElement as HTMLElement, card, consent, owner, http: TestBed.inject(HttpTestingController) };
}

function readTrial(http: HttpTestingController): TestRequest {
    const history = http.expectOne(request => request.url === historyUrl);
    expect(history.request.method).toBe('GET');
    expect(parseLocalDateInputValue(history.request.params.get('weekStart'))?.getDay()).toBe(1);
    return history;
}

describe('Premium trial review progress', () => {
    it('explains trial conditions before activation and only queries for a Food Diary trial', () => {
        const { card, root, http } = showBenefits(false);
        expect(root.textContent).toContain('PREMIUM_PAGE.TRIAL_REPORT.OFFER');
        card.componentRef.setInput('canTry', false);
        card.componentRef.setInput('accessActive', true);
        TestBed.tick();
        expect(root.textContent).toContain('PREMIUM_PAGE.FEATURES.WEEK.HINT');
        http.verify();
    });

    it.each([0, MINIMUM_DAYS - 1, MINIMUM_DAYS, MINIMUM_DAYS + EXTRA_DAYS])(
        'renders %i actual logged days with a four-day minimum',
        async days => {
            const { card, root, http } = showBenefits();
            expect(root.querySelector('fd-premium-trial-report fd-skeleton')).toBeInstanceOf(HTMLElement);
            readTrial(http).flush({ availability: 'trial', trialLoggedDays: days, weeks: [] });
            await card.whenStable();
            expect(root.textContent).toContain('PREMIUM_PAGE.TRIAL_REPORT.ACTIVE');
            expect(root.textContent).toContain(days > MINIMUM_DAYS ? 'PREMIUM_PAGE.TRIAL_REPORT.MORE' : 'PREMIUM_PAGE.TRIAL_REPORT.DAYS');
            expect(root.querySelectorAll('.meter > span')).toHaveLength(MINIMUM_DAYS);
            expect(root.querySelectorAll('.meter > .filled')).toHaveLength(Math.min(MINIMUM_DAYS, days));
            http.verify();
        },
    );

    it('does not invent a zero count and refreshes on accepting the analysis invitation', async () => {
        const { card, root, consent, http } = showBenefits();
        readTrial(http).flush({ availability: 'consent_required', weeks: [], trialLoggedDays: null });
        await card.whenStable();
        expect(root.textContent).toContain('PREMIUM_PAGE.TRIAL_REPORT.CONSENT');
        expect(root.querySelector('.meter')).toBeNull();
        consent.set({ weeklyAnalysisAcceptedAtUtc: '2026-12-31T05:00:00Z' });
        TestBed.tick();
        readTrial(http).flush({ availability: 'trial', trialLoggedDays: 2, weeks: [] });
        await card.whenStable();
        expect(root.textContent).toContain('PREMIUM_PAGE.TRIAL_REPORT.ACTIVE');
        expect(root.querySelectorAll('.meter > .filled')).toHaveLength(2);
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
