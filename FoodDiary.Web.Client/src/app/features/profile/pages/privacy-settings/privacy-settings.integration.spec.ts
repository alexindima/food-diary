import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideLocationMocks } from '@angular/common/testing';
import { ChangeDetectionStrategy, Component, signal, type WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { type FdUiToastInstance, FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { firstValueFrom, of, Subject, throwError } from 'rxjs';
import { afterEach, assert, describe, expect, it, type Mock, vi } from 'vitest';

import { environment } from '../../../../../environments/environment';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { AuthService } from '../../../../services/auth.service';
import { ExportService } from '../../../../shared/api/export.service';
import { type UserPrivacyState, UserService } from '../../../../shared/api/user.service';
import { MARKETING_ATTRIBUTION_ENABLED } from '../../../../shared/marketing/marketing-attribution-enabled';
import { MarketingConsentService } from '../../../../shared/marketing/marketing-consent.service';
import { BrowserStorageService } from '../../../../shared/platform/browser-storage.service';
import { CurrentLocalDayService } from '../../../../shared/platform/current-local-day.service';
import { PrivacyConsentPurpose } from '../../../../shared/privacy/privacy-consent-purpose';
import { PRIVACY_NOTICE_VERSION, WEEKLY_ANALYSIS_NOTICE_VERSION } from '../../../../shared/privacy/privacy-notice-version';
import {
    ASSISTANT_AVAILABLE,
    READ_ASSISTANT_CONSENT,
    type ReadAssistantConsent,
} from '../../../nutrition-assistant/contracts/assistant-availability';
import { PrivacySettingsComponent } from './privacy-settings';

const ACCEPTED_AT = '2026-11-02T10:00:00Z';
const INITIAL_STATE: UserPrivacyState = {
    noticeVersion: PRIVACY_NOTICE_VERSION,
    healthAcceptedAtUtc: ACCEPTED_AT,
    healthDeclinedAtUtc: null,
    aiAcceptedAtUtc: null,
    marketingAcceptedAtUtc: null,
};
const HEALTH_CARD = 'details[data-consent="health"]';
const AI_CARD = 'details[data-consent="ai"]';
const PRIVACY_DIALOG = 'fd-privacy-consent-dialog';
const AI_DIALOG = 'fd-ai-consent-dialog';
const HEALTH_DIALOG = 'fd-health-consent-dialog';
const DELETE_DIALOG = 'fd-confirm-delete-dialog';
const ACCOUNT_ACTIONS = 'fd-account-deletion-offer';
const CYCLE_PRIVACY = { method: 'GET', url: `${environment.apiUrls.cycles}/privacy` };
const CYCLE = { id: 'cycle-owner', nutritionInsightsConsentGranted: false, fertilitySignalsConsentGranted: true };
const CYCLE_CARD = 'details[data-consent="cycle"]';
const CYCLE_DATA = 'fd-privacy-cycle-data details';
const CYCLE_EXPORT = 'fd-cycle-export-dialog';
const CYCLE_EXPORT_PASSWORD = 'test-password';

@Component({ template: 'Another page', changeDetection: ChangeDetectionStrategy.OnPush })
class PrivacyExitComponent {}

afterEach(() => {
    TestBed.inject(FdUiDialogService).closeAll();
    vi.unstubAllGlobals();
    TestBed.inject(HttpTestingController).verify();
});

type PrivacyFixture = {
    getPrivacy: Mock<UserService['getPrivacy']>;
    updatePrivacy: Mock<UserService['updatePrivacy']>;
    deleteCurrentUser: Mock<UserService['deleteCurrentUser']>;
    exportPersonalData: Mock<ExportService['exportPersonalData']>;
    exportCycle: Mock<ExportService['exportCycle']>;
    requestCycleExportCode: Mock<ExportService['requestCycleExportCode']>;
    exportSensitiveCycle: Mock<ExportService['exportSensitiveCycle']>;
    onLogoutAsync: Mock<AuthService['onLogoutAsync']>;
};

function configurePrivacy(initialState = INITIAL_STATE, hasCurrentUser = true, hasPassword = true): PrivacyFixture {
    vi.stubGlobal(
        'matchMedia',
        vi.fn(() => ({ matches: false })),
    );
    let state = initialState;
    const getPrivacy = vi.fn<UserService['getPrivacy']>().mockImplementation(() => of(state));
    const updatePrivacy = vi.fn<UserService['updatePrivacy']>().mockImplementation((purpose, granted) => {
        if (purpose === PrivacyConsentPurpose.HealthTracking) {
            state = {
                ...state,
                healthAcceptedAtUtc: granted ? ACCEPTED_AT : null,
                healthDeclinedAtUtc: granted ? null : ACCEPTED_AT,
            };
        }
        if (purpose === PrivacyConsentPurpose.WeeklyNutritionAnalysis) {
            state = { ...state, weeklyAnalysisAcceptedAtUtc: granted ? ACCEPTED_AT : null };
        }
        if (purpose === PrivacyConsentPurpose.AiProcessing) {
            state = { ...state, aiAcceptedAtUtc: granted ? ACCEPTED_AT : null };
        }
        return of(undefined);
    });
    const deleteCurrentUser = vi.fn<UserService['deleteCurrentUser']>().mockReturnValue(of(true));
    const exportPersonalData = vi.fn<ExportService['exportPersonalData']>().mockReturnValue(of(undefined));
    const exportCycle = vi.fn<ExportService['exportCycle']>().mockReturnValue(of(undefined));
    const requestCycleExportCode = vi.fn<ExportService['requestCycleExportCode']>();
    const exportSensitiveCycle = vi.fn<ExportService['exportSensitiveCycle']>().mockReturnValue(of(undefined));
    const onLogoutAsync = vi.fn<AuthService['onLogoutAsync']>().mockResolvedValue(undefined);
    TestBed.configureTestingModule({
        providers: [
            provideRouter(
                [
                    { path: 'privacy-settings', component: PrivacySettingsComponent },
                    { path: 'other', component: PrivacyExitComponent },
                ],
                withComponentInputBinding(),
            ),
            // A dialog's deferred history.back() must not navigate the next routed test fixture.
            provideLocationMocks(),
            provideHttpClient(),
            provideHttpClientTesting(),
            provideTranslateTesting(),
            {
                provide: UserService,
                useValue: {
                    user: signal(hasCurrentUser ? { id: 'privacy-owner', hasPassword, hasTelegramIdentity: true } : null),
                    getPrivacy,
                    updatePrivacy,
                    deleteCurrentUser,
                },
            },
            { provide: AuthService, useValue: { onLogoutAsync, isAuthenticated: (): boolean => true } },
            { provide: ExportService, useValue: { exportPersonalData, exportCycle, requestCycleExportCode, exportSensitiveCycle } },
            { provide: CurrentLocalDayService, useValue: { today: signal(new Date('2026-10-02T12:00:00')) } },
            { provide: MARKETING_ATTRIBUTION_ENABLED, useValue: false },
            {
                provide: MarketingConsentService,
                useValue: { changed: new Subject<boolean>(), currentDecision: signal(null), accountSyncFailed: signal(false) },
            },
            { provide: BrowserStorageService, useValue: { getItem: (): null => null } },
        ],
    });
    return {
        getPrivacy,
        updatePrivacy,
        deleteCurrentUser,
        exportPersonalData,
        exportCycle,
        requestCycleExportCode,
        exportSensitiveCycle,
        onLogoutAsync,
    };
}

async function renderPrivacyAsync(cycle: typeof CYCLE | null = null): Promise<RouterTestingHarness> {
    const harness = await RouterTestingHarness.create('/privacy-settings');
    TestBed.inject(HttpTestingController).expectOne(CYCLE_PRIVACY).flush(cycle);
    await redrawAsync(harness);
    return harness;
}

async function redrawAsync(harness: RouterTestingHarness): Promise<void> {
    await harness.fixture.whenStable();
    harness.detectChanges();
}

function renderedSurface(parent: ParentNode, selector: string): HTMLElement {
    const surface = parent.querySelector(selector);
    if (!(surface instanceof HTMLElement)) {
        throw new Error(`Expected rendered privacy surface ${selector}`);
    }
    return surface;
}

function renderedButton(parent: ParentNode, label: string): HTMLButtonElement {
    const match = Array.from(parent.querySelectorAll('button')).find(
        button => button.querySelector('.fd-ui-button__label')?.textContent.trim() === label,
    );
    if (match === undefined) {
        throw new Error(`Expected rendered privacy action ${label}`);
    }
    return match;
}

function expandConsent(page: HTMLElement, selector: string): HTMLElement {
    const row = renderedSurface(page, selector);
    renderedSurface(row, 'summary').click();
    expect(row.hasAttribute('open')).toBe(true);
    return row;
}

function fillExportPassword(dialog: HTMLElement): HTMLInputElement {
    const input = dialog.querySelector('input[type="password"]');
    if (!(input instanceof HTMLInputElement)) {
        throw new Error('Expected a password field for the sensitive cycle export');
    }
    input.value = CYCLE_EXPORT_PASSWORD;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return input;
}

async function submitCycleExportAsync(harness: RouterTestingHarness, download: HTMLElement, sensitive: boolean): Promise<void> {
    download.click();
    await redrawAsync(harness);
    const dialog = renderedSurface(document, CYCLE_EXPORT);
    if (sensitive) {
        fillExportPassword(dialog);
        await redrawAsync(harness);
    }
    const label = sensitive ? 'CYCLE_TRACKING.SENSITIVE_EXPORT_CONFIRM' : 'CYCLE_TRACKING.EXPORT_CYCLE';
    renderedButton(renderedSurface(dialog, '.fd-ui-dialog__footer'), label).click();
    await redrawAsync(harness);
    expect(document.querySelector(CYCLE_EXPORT)).toBeNull();
}

async function chooseDeleteActionAsync(harness: RouterTestingHarness, label: string): Promise<void> {
    const action = await vi.waitFor(() => {
        harness.detectChanges();
        return renderedButton(renderedSurface(document, DELETE_DIALOG), label);
    });
    action.click();
    await redrawAsync(harness);
}

function agree(dialog: HTMLElement, selector: string): void {
    const checkbox = dialog.querySelector(selector);
    if (!(checkbox instanceof HTMLInputElement)) {
        throw new Error(`Expected privacy agreement ${selector}`);
    }
    checkbox.click();
    expect(checkbox.checked).toBe(true);
}

describe('Assistant consent link', () => {
    const selector = 'a[data-consent="assistant"]';
    function configureAssistant(): { available: WritableSignal<boolean>; read: Mock<ReadAssistantConsent>; owner: WritableSignal<string> } {
        configurePrivacy({ ...INITIAL_STATE, aiAcceptedAtUtc: ACCEPTED_AT });
        const available = signal(false);
        const owner = signal('privacy-owner');
        const read = vi.fn<ReadAssistantConsent>();
        TestBed.configureTestingModule({
            providers: [
                { provide: ASSISTANT_AVAILABLE, useValue: available },
                { provide: READ_ASSISTANT_CONSENT, useValue: read },
                {
                    provide: AuthService,
                    useValue: { isAuthenticated: (): boolean => true, getUserId: owner, getSessionKey: signal('session') },
                },
            ],
        });
        return { available, read, owner };
    }

    it('reads only while available and links directly to settings without changing any consent', async () => {
        const { available, read } = configureAssistant();
        const harness = await renderPrivacyAsync();
        expect(document.querySelector(selector)).toBeNull();
        expect(read).not.toHaveBeenCalled();
        read.mockReturnValue(of('granted'));
        available.set(true);
        await redrawAsync(harness);
        const link = renderedSurface(document, selector);
        expect(link.getAttribute('href')).toBe('/nutrition-assistant?section=settings');
        expect(link.textContent).toContain('PRIVACY_CHOICES.GRANTED');
        expect(read).toHaveBeenCalledTimes(1);
        available.set(false);
        await redrawAsync(harness);
        expect(document.querySelector(selector)).toBeNull();
    });

    it('never substitutes a previous account or missing status for a declined consent', async () => {
        const { available, owner, read } = configureAssistant();
        read.mockReturnValueOnce(of('granted'))
            .mockReturnValueOnce(throwError(() => new Error('offline')))
            .mockReturnValueOnce(of('not-granted'))
            .mockReturnValueOnce(of('disabled'));
        available.set(true);
        const harness = await renderPrivacyAsync();
        expect(renderedSurface(document, selector).textContent).toContain('PRIVACY_CHOICES.GRANTED');
        owner.set('offline');
        await redrawAsync(harness);
        const unavailable = renderedSurface(document, selector);
        expect(unavailable.textContent).toContain('PRIVACY_CHOICES.ASSISTANT_UNKNOWN');
        expect(unavailable.textContent).not.toContain('PRIVACY_CHOICES.NOT_GRANTED');
        owner.set('declined');
        await redrawAsync(harness);
        expect(renderedSurface(document, selector).textContent).toContain('PRIVACY_CHOICES.NOT_GRANTED');
        owner.set('disabled');
        await redrawAsync(harness);
        expect(document.querySelector(selector)).toBeNull();
    });
});

describe('Routed privacy policy link', () => {
    it('updates the policy destination and label in both directions when the UI language changes', async () => {
        const { getPrivacy, updatePrivacy } = configurePrivacy();
        const translate = TestBed.inject(TranslateService);
        const english = 'Privacy policy';
        const russian = 'Политика конфиденциальности';
        translate.setTranslation('en', { USER_MANAGE: { PRIVACY_POLICY_LINK: english } });
        translate.setTranslation('ru', { USER_MANAGE: { PRIVACY_POLICY_LINK: russian } });
        await firstValueFrom(translate.use('en'));
        const harness = await renderPrivacyAsync();
        const link = renderedSurface(document, 'fd-privacy-settings a.privacy-settings__policy');
        expect(link.getAttribute('href')).toBe('/privacy-policy');
        expect(link.textContent).toContain(english);

        await firstValueFrom(translate.use('ru'));
        await redrawAsync(harness);
        expect(link.getAttribute('href')).toBe('/ru/privacy-policy');
        expect(link.textContent).toContain(russian);

        await firstValueFrom(translate.use('en'));
        await redrawAsync(harness);
        expect(link.getAttribute('href')).toBe('/privacy-policy');
        expect(link.textContent).toContain(english);
        expect(getPrivacy).toHaveBeenCalledOnce();
        expect(updatePrivacy).not.toHaveBeenCalled();
    });
});

describe('Routed privacy disclosures and withdrawal', () => {
    it('starts with both consents closed and shows the existing terms without changing either choice', async () => {
        const { updatePrivacy } = configurePrivacy();
        const harness = await renderPrivacyAsync();
        const page = renderedSurface(document, 'fd-privacy-settings');
        for (const [row, status] of [
            [HEALTH_CARD, 'GRANTED'],
            [AI_CARD, 'NOT_GRANTED'],
        ] as const) {
            const choice = renderedSurface(page, row);
            expect(choice.hasAttribute('open')).toBe(false);
            expect(renderedSurface(choice, 'summary').textContent).toContain(`PRIVACY_CHOICES.${status}`);
        }
        for (const [row, terms] of [
            [HEALTH_CARD, 'HEALTH_TEXT'],
            [AI_CARD, 'AI_DETAILS'],
        ] as const) {
            const choice = expandConsent(page, row);
            renderedButton(choice, 'PRIVACY_CHOICES.DETAILS').click();
            await redrawAsync(harness);
            const dialog = renderedSurface(document, PRIVACY_DIALOG);
            expect(dialog.textContent).toContain(`PRIVACY_CHOICES.${terms}`);
            if (row === HEALTH_CARD) {
                expect(dialog.textContent).toContain('PRIVACY_CHOICES.WITHDRAWAL');
            }
            renderedButton(dialog, 'COMMON.CLOSE').click();
            await redrawAsync(harness);
            renderedSurface(choice, 'summary').click();
            expect(choice.hasAttribute('open')).toBe(false);
        }
        expect(updatePrivacy).not.toHaveBeenCalled();
    });

    it('requires a separate confirmation for the weekly diary and permits withdrawal', async () => {
        const { updatePrivacy } = configurePrivacy({
            ...INITIAL_STATE,
            aiAcceptedAtUtc: ACCEPTED_AT,
            weeklyAnalysisNoticeVersion: WEEKLY_ANALYSIS_NOTICE_VERSION,
        });
        const harness = await renderPrivacyAsync();
        const page = renderedSurface(document, 'fd-privacy-settings');
        const row = expandConsent(page, 'details[data-consent="weekly"]');
        renderedButton(row, 'PRIVACY_CHOICES.REVIEW').click();
        await redrawAsync(harness);
        const dialog = renderedSurface(document, PRIVACY_DIALOG);
        expect(dialog.textContent).toContain('PRIVACY_CHOICES.WEEKLY_DETAILS');
        expect(updatePrivacy).not.toHaveBeenCalled();
        renderedButton(dialog, 'PRIVACY_CHOICES.WEEKLY_CONFIRM').click();
        await redrawAsync(harness);
        expect(updatePrivacy).toHaveBeenCalledWith(PrivacyConsentPurpose.WeeklyNutritionAnalysis, true, WEEKLY_ANALYSIS_NOTICE_VERSION);
        renderedButton(row, 'PRIVACY_CHOICES.WITHDRAW').click();
        await redrawAsync(harness);
        renderedButton(renderedSurface(document, PRIVACY_DIALOG), 'PRIVACY_CHOICES.WITHDRAW').click();
        await redrawAsync(harness);
        expect(updatePrivacy).toHaveBeenCalledWith(PrivacyConsentPurpose.WeeklyNutritionAnalysis, false, WEEKLY_ANALYSIS_NOTICE_VERSION);
    });

    it('only withdraws health consent after explicit confirmation and keeps the AI choice intact', async () => {
        const { updatePrivacy, deleteCurrentUser } = configurePrivacy({ ...INITIAL_STATE, aiAcceptedAtUtc: ACCEPTED_AT });
        const harness = await renderPrivacyAsync();
        const page = renderedSurface(document, 'fd-privacy-settings');
        const health = expandConsent(page, HEALTH_CARD);
        const withdraw = renderedButton(health, 'PRIVACY_CHOICES.WITHDRAW');
        withdraw.click();
        await redrawAsync(harness);
        const dialog = renderedSurface(document, PRIVACY_DIALOG);
        expect(dialog.textContent).toContain('PRIVACY_CHOICES.HEALTH_WARNING');
        renderedButton(dialog, 'COMMON.CANCEL').click();
        await redrawAsync(harness);
        expect(updatePrivacy).not.toHaveBeenCalled();

        withdraw.click();
        await redrawAsync(harness);
        renderedButton(renderedSurface(document, PRIVACY_DIALOG), 'PRIVACY_CHOICES.WITHDRAW').click();
        await redrawAsync(harness);
        expect(updatePrivacy).toHaveBeenCalledExactlyOnceWith(PrivacyConsentPurpose.HealthTracking, false, PRIVACY_NOTICE_VERSION);
        expect(renderedSurface(page, AI_CARD).textContent).toContain('PRIVACY_CHOICES.AI_WARNING_WITHOUT_HEALTH');
        expect(page.textContent).toContain('PRIVACY_CHOICES.DELETE_OFFER_TITLE');
        expect(deleteCurrentUser).not.toHaveBeenCalled();
    });
});

describe('Routed privacy settings loading', () => {
    it('retries both failed reads once, then retries only the unavailable settings', async () => {
        const { getPrivacy, updatePrivacy } = configurePrivacy();
        getPrivacy.mockReturnValueOnce(throwError(() => new Error('Offline')));
        const harness = await RouterTestingHarness.create('/privacy-settings');
        const http = TestBed.inject(HttpTestingController);
        const toasts = TestBed.inject(FdUiToastService);
        const active = (): FdUiToastInstance[] => toasts.toasts().filter(toast => !toast.leaving);
        http.expectOne(CYCLE_PRIVACY).flush(null, { status: 503, statusText: 'Unavailable' });
        await redrawAsync(harness);
        expect(renderedSurface(document, 'fd-privacy-settings').querySelector('fd-ui-inline-alert')).toBeNull();
        expect(active()).toMatchObject([{ message: 'PRIVACY_CHOICES.LOAD_ERROR', action: 'ERRORS.RETRY' }]);
        const [first] = active();
        assert.isDefined(first);
        toasts.triggerAction(first.id);
        http.expectOne(CYCLE_PRIVACY).flush(null, { status: 503, statusText: 'Unavailable' });
        await redrawAsync(harness);
        expect(getPrivacy).toHaveBeenCalledTimes(2);
        expect(active()).toMatchObject([{ message: 'PRIVACY_CHOICES.CYCLE_LOAD_ERROR', action: 'ERRORS.RETRY' }]);
        const [second] = active();
        assert.isDefined(second);
        toasts.triggerAction(second.id);
        http.expectOne(CYCLE_PRIVACY).flush(CYCLE);
        await redrawAsync(harness);
        expect(active()).toHaveLength(0);
        expect(getPrivacy).toHaveBeenCalledTimes(2);
        expect(updatePrivacy).not.toHaveBeenCalled();
        expect(document.querySelector(CYCLE_CARD)).toBeInstanceOf(HTMLElement);
    });
});

describe('Routed privacy consent choices', () => {
    it('recovers from the initial read error and grants health consent after native review', async () => {
        const { getPrivacy, updatePrivacy } = configurePrivacy({ ...INITIAL_STATE, healthAcceptedAtUtc: null });
        getPrivacy.mockReturnValueOnce(throwError(() => new Error('Privacy settings unavailable')));
        const harness = await renderPrivacyAsync();
        const page = renderedSurface(document, 'fd-privacy-settings');
        const toasts = TestBed.inject(FdUiToastService);
        expect(toasts.toasts()).toMatchObject([{ message: 'PRIVACY_CHOICES.LOAD_ERROR', action: 'ERRORS.RETRY' }]);
        expect(page.textContent).not.toContain('PRIVACY_CHOICES.LOAD_ERROR');

        renderedButton(expandConsent(page, HEALTH_CARD), 'PRIVACY_CHOICES.REVIEW').click();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(document.querySelector(HEALTH_DIALOG)).not.toBeNull();
        });
        const dialog = renderedSurface(document, HEALTH_DIALOG);
        const accept = renderedButton(dialog, 'PRIVACY_CHOICES.ACCEPT');
        expect(accept.disabled).toBe(true);
        accept.click();
        expect(updatePrivacy).not.toHaveBeenCalled();

        agree(dialog, '#health-consent-agreement');
        await redrawAsync(harness);
        expect(accept.disabled).toBe(false);
        accept.click();
        await redrawAsync(harness);

        expect(updatePrivacy).toHaveBeenCalledExactlyOnceWith(PrivacyConsentPurpose.HealthTracking, true, PRIVACY_NOTICE_VERSION);
        expect(toasts.toasts().filter(toast => !toast.leaving)).toHaveLength(0);
        expect(renderedSurface(page, HEALTH_CARD).textContent).toContain('PRIVACY_CHOICES.HEALTH_ALLOWED');
        expect(renderedSurface(page, AI_CARD).textContent).toContain('PRIVACY_CHOICES.AI_OPTIONAL');
    });

    it('keeps one AI review open during rapid repeated activation and allows a fresh review after canceling', async () => {
        const { updatePrivacy } = configurePrivacy();
        const harness = await renderPrivacyAsync();
        const page = renderedSurface(document, 'fd-privacy-settings');
        const review = renderedButton(expandConsent(page, AI_CARD), 'PRIVACY_CHOICES.REVIEW');
        review.click();
        review.click();
        await redrawAsync(harness);

        expect(document.querySelectorAll(AI_DIALOG)).toHaveLength(1);
        renderedButton(renderedSurface(document, AI_DIALOG), 'AI_CONSENT.CANCEL').click();
        await redrawAsync(harness);
        expect(updatePrivacy).not.toHaveBeenCalled();
        expect(document.querySelector(AI_DIALOG)).toBeNull();

        review.click();
        await redrawAsync(harness);
        expect(document.querySelectorAll(AI_DIALOG)).toHaveLength(1);
    });

    it('applies a confirmed AI choice and allows withdrawal independently of the granted health choice', async () => {
        const { updatePrivacy } = configurePrivacy();
        const harness = await renderPrivacyAsync();
        const page = renderedSurface(document, 'fd-privacy-settings');
        renderedButton(expandConsent(page, AI_CARD), 'PRIVACY_CHOICES.REVIEW').click();
        await redrawAsync(harness);
        const dialog = renderedSurface(document, AI_DIALOG);
        const accept = renderedButton(dialog, 'AI_CONSENT.ACCEPT');
        expect(accept.disabled).toBe(true);
        agree(dialog, '#ai-consent-agree');
        await redrawAsync(harness);
        expect(updatePrivacy).not.toHaveBeenCalled();
        accept.click();
        await redrawAsync(harness);

        expect(updatePrivacy).toHaveBeenCalledExactlyOnceWith(PrivacyConsentPurpose.AiProcessing, true, PRIVACY_NOTICE_VERSION);
        expect(renderedSurface(page, AI_CARD).textContent).toContain('PRIVACY_CHOICES.AI_ALLOWED');
        renderedButton(renderedSurface(page, AI_CARD), 'PRIVACY_CHOICES.WITHDRAW').click();
        await redrawAsync(harness);
        expect(updatePrivacy).toHaveBeenCalledOnce();
        const confirmation = renderedSurface(document, PRIVACY_DIALOG);
        expect(confirmation.textContent).toContain('PRIVACY_CHOICES.AI_WARNING');
        renderedButton(confirmation, 'PRIVACY_CHOICES.WITHDRAW').click();
        await redrawAsync(harness);

        expect(updatePrivacy).toHaveBeenLastCalledWith(PrivacyConsentPurpose.AiProcessing, false, PRIVACY_NOTICE_VERSION);
        expect(renderedSurface(page, AI_CARD).textContent).toContain('PRIVACY_CHOICES.AI_OPTIONAL');
        expect(renderedSurface(page, HEALTH_CARD).textContent).toContain('PRIVACY_CHOICES.HEALTH_ALLOWED');
    });
});

describe('Routed cycle privacy', () => {
    it('only shows the cycle choices and downloads for an existing profile', async () => {
        configurePrivacy();
        await renderPrivacyAsync();
        expect(document.querySelector(CYCLE_CARD)).toBeNull();
        expect(document.querySelector(CYCLE_DATA)).toBeNull();
        expect(renderedButton(document, 'PRIVACY_CHOICES.DOWNLOAD').disabled).toBe(false);
    });

    it('opens the consent row from the journal link after loading and keeps sensitive storage enabled on cancel', async () => {
        configurePrivacy();
        const harness = await RouterTestingHarness.create('/privacy-settings?section=cycle');
        const page = renderedSurface(document, 'fd-privacy-settings');
        const health = renderedSurface(page, HEALTH_CARD);
        expect(page.querySelector('[aria-busy="true"] [inert] fd-page-skeleton')).toBeInstanceOf(HTMLElement);
        expect(health.closest('[inert]')).toBeNull();
        expect(renderedButton(page, 'PRIVACY_CHOICES.DOWNLOAD').disabled).toBe(false);
        TestBed.inject(HttpTestingController).expectOne(CYCLE_PRIVACY).flush(CYCLE);
        await redrawAsync(harness);

        expect(renderedSurface(page, HEALTH_CARD)).toBe(health);
        expect(page.querySelector('fd-page-skeleton')).toBeNull();
        const consent = renderedSurface(page, CYCLE_CARD);
        expect(consent.hasAttribute('open')).toBe(true);
        expect(consent.textContent).toContain('PRIVACY_CHOICES.CYCLE_WITHDRAWAL');
        expect(consent.textContent).not.toContain('PRIVACY_CHOICES.WITHDRAW');
        expect(renderedSurface(page, CYCLE_DATA).hasAttribute('open')).toBe(false);
        const fertility = renderedSurface(consent, 'button[aria-label="PRIVACY_CHOICES.CYCLE_FERTILITY"]');
        expect(fertility.getAttribute('aria-checked')).toBe('true');
        fertility.click();
        await redrawAsync(harness);
        const confirmation = renderedSurface(document, 'fd-ui-confirm-dialog');
        expect(confirmation.textContent).toContain('PRIVACY_CHOICES.CYCLE_FERTILITY_WARNING');
        renderedButton(confirmation, 'COMMON.CANCEL').click();
        await redrawAsync(harness);
        expect(fertility.getAttribute('aria-checked')).toBe('true');
    });

    it('keeps cycle deletion available after health withdrawal without enabling exports or deleting the account', async () => {
        const { deleteCurrentUser } = configurePrivacy({ ...INITIAL_STATE, healthAcceptedAtUtc: null, healthDeclinedAtUtc: ACCEPTED_AT });
        const harness = await renderPrivacyAsync(CYCLE);
        const page = renderedSurface(document, 'fd-privacy-settings');
        expect(renderedSurface(page, CYCLE_CARD).hasAttribute('open')).toBe(false);
        const consent = expandConsent(page, CYCLE_CARD);
        expect(consent.querySelectorAll('button[role="switch"]:disabled')).toHaveLength(2);
        const data = expandConsent(renderedSurface(page, ACCOUNT_ACTIONS), CYCLE_DATA);
        expect(data.textContent).toContain('PRIVACY_CHOICES.CYCLE_HEALTH_REQUIRED');
        expect(data.querySelectorAll('.export button:disabled')).toHaveLength(2);
        renderedButton(data, 'CYCLE_TRACKING.DELETE_CYCLE').click();
        await redrawAsync(harness);
        const confirmation = renderedSurface(document, 'fd-ui-confirm-dialog');
        expect(confirmation.textContent).toContain('CYCLE_TRACKING.DELETE_CYCLE_MESSAGE');
        renderedButton(confirmation, 'CYCLE_TRACKING.DELETE_CYCLE').click();
        await redrawAsync(harness);
        const http = TestBed.inject(HttpTestingController);
        http.expectOne({ method: 'DELETE', url: `${environment.apiUrls.cycles}/${CYCLE.id}` }).flush(null);
        await redrawAsync(harness);
        expect(page.querySelector(CYCLE_CARD)).toBeNull();
        expect(page.querySelector(CYCLE_DATA)).toBeNull();
        expect(renderedButton(page, 'PRIVACY_CHOICES.DELETE_ACCOUNT').disabled).toBe(false);
        expect(deleteCurrentUser).not.toHaveBeenCalled();
    });
});

describe('Routed cycle data exports', () => {
    it('opens the requested CSV dialog and keeps account deletion unavailable until the dialog closes', async () => {
        const { exportPersonalData, exportCycle, exportSensitiveCycle } = configurePrivacy();
        const harness = await renderPrivacyAsync(CYCLE);
        const account = renderedSurface(document, ACCOUNT_ACTIONS);
        const data = expandConsent(account, CYCLE_DATA);
        const remove = renderedButton(account, 'PRIVACY_CHOICES.DELETE_ACCOUNT');
        for (const [action, title, passwords] of [
            ['CYCLE_STANDARD', 'EXPORT_CYCLE', 0],
            ['CYCLE_EXTENDED', 'SENSITIVE_EXPORT_TITLE', 1],
        ] as const) {
            renderedSurface(data, `button[aria-label$="PRIVACY_CHOICES.${action}"]`).click();
            await redrawAsync(harness);
            const dialog = renderedSurface(document, CYCLE_EXPORT);
            expect(dialog.textContent).toContain(`CYCLE_TRACKING.${title}`);
            expect(dialog.querySelectorAll('input[type="password"]')).toHaveLength(passwords);
            expect(remove.disabled).toBe(true);
            const footer = renderedSurface(dialog, 'form > fd-ui-dialog-shell .fd-ui-dialog__footer');
            renderedButton(footer, 'COMMON.CANCEL').click();
            await redrawAsync(harness);
            expect(dialog.isConnected).toBe(false);
            expect(remove.disabled).toBe(false);
        }
        expect(exportPersonalData).not.toHaveBeenCalled();
        expect(exportCycle).not.toHaveBeenCalled();
        expect(exportSensitiveCycle).not.toHaveBeenCalled();
    });

    it.each([
        { action: 'CYCLE_STANDARD', error: 'EXPORT_FAILED', sensitive: false },
        { action: 'CYCLE_EXTENDED', error: 'SENSITIVE_EXPORT_FAILED', sensitive: true },
    ])('submits only the selected $action download and supports retry after failure', async ({ action, error, sensitive }) => {
        const { exportCycle, exportSensitiveCycle, exportPersonalData } = configurePrivacy();
        const pending = new Subject<void>();
        const request = sensitive ? exportSensitiveCycle : exportCycle;
        request.mockReturnValueOnce(pending);
        const harness = await renderPrivacyAsync(CYCLE);
        const account = renderedSurface(document, ACCOUNT_ACTIONS);
        const data = expandConsent(account, CYCLE_DATA);
        const download = renderedSurface(data, `button[aria-label$="PRIVACY_CHOICES.${action}"]`);
        const range = { dateFrom: '2026-09-03', dateTo: '2026-10-02', timeZoneOffsetMinutes: -new Date().getTimezoneOffset() };
        const payload = sensitive ? { ...range, currentPassword: CYCLE_EXPORT_PASSWORD } : range;

        await submitCycleExportAsync(harness, download, sensitive);
        expect(request).toHaveBeenCalledExactlyOnceWith(payload);
        expect(data.querySelectorAll('.export button:disabled')).toHaveLength(2);
        expect(renderedButton(account, 'PRIVACY_CHOICES.DELETE_ACCOUNT').disabled).toBe(true);
        pending.error(new Error('Export unavailable'));
        await redrawAsync(harness);
        expect(TestBed.inject(FdUiToastService).toasts()).toContainEqual(expect.objectContaining({ message: `CYCLE_TRACKING.${error}` }));
        await submitCycleExportAsync(harness, download, sensitive);
        expect(request).toHaveBeenCalledTimes(2);
        expect(request).toHaveBeenLastCalledWith(payload);
        expect(sensitive ? exportCycle : exportSensitiveCycle).not.toHaveBeenCalled();
        expect(exportPersonalData).not.toHaveBeenCalled();
        expect(renderedButton(account, 'PRIVACY_CHOICES.DELETE_ACCOUNT').disabled).toBe(false);
    });
});

describe('Routed cycle confirmation', () => {
    it('keeps the passwordless Telegram flow open until the sensitive download succeeds', async () => {
        const { requestCycleExportCode, exportSensitiveCycle, exportCycle } = configurePrivacy(INITIAL_STATE, true, false);
        const challengeId = '54815bdd-c76e-4797-9d0a-af0edbbd90b1';
        requestCycleExportCode.mockReturnValue(of({ challengeId, expiresInSeconds: 300, resendAfterSeconds: 60 }));
        const harness = await renderPrivacyAsync(CYCLE);
        const data = expandConsent(renderedSurface(document, ACCOUNT_ACTIONS), CYCLE_DATA);
        renderedSurface(data, 'button[aria-label$="PRIVACY_CHOICES.CYCLE_EXTENDED"]').click();
        await redrawAsync(harness);
        const dialog = renderedSurface(document, CYCLE_EXPORT);
        expect(dialog.querySelector('input[type="password"]')).toBeNull();
        expect(requestCycleExportCode).not.toHaveBeenCalled();
        renderedButton(dialog, 'CYCLE_TRACKING.EXPORT_CODE_SEND').click();
        await redrawAsync(harness);
        const request = {
            channel: 'telegram',
            dateFrom: '2026-09-03',
            dateTo: '2026-10-02',
            timeZoneOffsetMinutes: -new Date().getTimezoneOffset(),
        };
        expect(requestCycleExportCode).toHaveBeenCalledExactlyOnceWith(request);
        const control = renderedSurface(dialog, 'input[autocomplete="one-time-code"]');
        if (!(control instanceof HTMLInputElement)) {
            throw new Error('Expected a confirmation code field');
        }
        control.value = '012345';
        control.dispatchEvent(new Event('input', { bubbles: true }));
        await redrawAsync(harness);
        renderedButton(dialog, 'CYCLE_TRACKING.SENSITIVE_EXPORT_CONFIRM').click();
        await redrawAsync(harness);
        expect(exportSensitiveCycle).toHaveBeenCalledExactlyOnceWith({ ...request, challengeId, confirmationCode: '012345' });
        expect(exportCycle).not.toHaveBeenCalled();
        expect(document.querySelector(CYCLE_EXPORT)).toBeNull();
    });

    it('discards the open password form when leaving privacy without exporting cycle data', async () => {
        const { exportCycle, exportSensitiveCycle } = configurePrivacy();
        const harness = await renderPrivacyAsync(CYCLE);
        const data = expandConsent(renderedSurface(document, ACCOUNT_ACTIONS), CYCLE_DATA);
        renderedSurface(data, 'button[aria-label$="PRIVACY_CHOICES.CYCLE_EXTENDED"]').click();
        await redrawAsync(harness);
        const password = fillExportPassword(renderedSurface(document, CYCLE_EXPORT));
        await redrawAsync(harness);
        expect(password.value).toBe(CYCLE_EXPORT_PASSWORD);

        await harness.navigateByUrl('/other', PrivacyExitComponent);
        expect(password.isConnected).toBe(false);
        expect(document.querySelector(CYCLE_EXPORT)).toBeNull();
        expect(exportCycle).not.toHaveBeenCalled();
        expect(exportSensitiveCycle).not.toHaveBeenCalled();
    });
});

describe('Routed privacy account actions', () => {
    it('blocks account deletion during an export and lets that export be retried after failure', async () => {
        const { deleteCurrentUser, exportPersonalData } = configurePrivacy();
        const pending = new Subject<void>();
        exportPersonalData.mockReturnValueOnce(pending);
        const harness = await renderPrivacyAsync();
        const page = renderedSurface(document, 'fd-privacy-settings');
        const actions = renderedSurface(page, ACCOUNT_ACTIONS);
        const download = renderedButton(actions, 'PRIVACY_CHOICES.DOWNLOAD');
        const remove = renderedButton(actions, 'PRIVACY_CHOICES.DELETE_ACCOUNT');
        download.click();
        await redrawAsync(harness);

        expect(download.getAttribute('aria-busy')).toBe('true');
        expect(remove.disabled).toBe(true);
        remove.click();
        expect(document.querySelector(DELETE_DIALOG)).toBeNull();
        expect(deleteCurrentUser).not.toHaveBeenCalled();

        await vi.waitFor(() => {
            expect(exportPersonalData).toHaveBeenCalledOnce();
        });
        pending.error(new Error('Export unavailable'));
        await redrawAsync(harness);
        const toasts = TestBed.inject(FdUiToastService);
        expect(toasts.toasts()).toMatchObject([{ message: 'PRIVACY_CHOICES.ERROR', action: undefined }]);
        expect(page.textContent).not.toContain('PRIVACY_CHOICES.ERROR');
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(download.disabled).toBe(false);
            expect(remove.disabled).toBe(false);
        });
        download.click();
        await vi.waitFor(() => {
            expect(exportPersonalData).toHaveBeenCalledTimes(2);
        });
        await redrawAsync(harness);

        expect(toasts.toasts().filter(toast => !toast.leaving)).toHaveLength(0);
    });

    it('cancels a delete prompt, exposes a failed confirmed delete, and logs out only after successful retry', async () => {
        const { deleteCurrentUser, onLogoutAsync } = configurePrivacy();
        const pending = new Subject<boolean>();
        deleteCurrentUser.mockReturnValueOnce(pending);
        const harness = await renderPrivacyAsync();
        const actions = renderedSurface(document, ACCOUNT_ACTIONS);
        const remove = renderedButton(actions, 'PRIVACY_CHOICES.DELETE_ACCOUNT');
        remove.click();
        await chooseDeleteActionAsync(harness, 'COMMON.CANCEL');
        expect(deleteCurrentUser).not.toHaveBeenCalled();
        expect(onLogoutAsync).not.toHaveBeenCalled();

        remove.click();
        await chooseDeleteActionAsync(harness, 'PRIVACY_CHOICES.DELETE_ACCOUNT');
        expect(remove.getAttribute('aria-busy')).toBe('true');
        expect(deleteCurrentUser).toHaveBeenCalledOnce();
        expect(onLogoutAsync).not.toHaveBeenCalled();

        pending.next(false);
        pending.complete();
        await redrawAsync(harness);
        expect(actions.textContent).toContain('USER_MANAGE.DELETE_ACCOUNT_ERROR');
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(remove.disabled).toBe(false);
        });
        expect(onLogoutAsync).not.toHaveBeenCalled();
        remove.click();
        await chooseDeleteActionAsync(harness, 'PRIVACY_CHOICES.DELETE_ACCOUNT');

        expect(deleteCurrentUser).toHaveBeenCalledTimes(2);
        expect(onLogoutAsync).toHaveBeenCalledExactlyOnceWith(true);
        expect(actions.textContent).not.toContain('USER_MANAGE.DELETE_ACCOUNT_ERROR');
    });

    it('shows a deletion error if there is no account identity and opens no confirmation', async () => {
        const { deleteCurrentUser, onLogoutAsync } = configurePrivacy(INITIAL_STATE, false);
        const harness = await renderPrivacyAsync();
        const actions = renderedSurface(document, ACCOUNT_ACTIONS);
        renderedButton(actions, 'PRIVACY_CHOICES.DELETE_ACCOUNT').click();
        await redrawAsync(harness);

        expect(actions.textContent).toContain('USER_MANAGE.DELETE_ACCOUNT_ERROR');
        expect(document.querySelector(DELETE_DIALOG)).toBeNull();
        expect(deleteCurrentUser).not.toHaveBeenCalled();
        expect(onLogoutAsync).not.toHaveBeenCalled();
    });
});
