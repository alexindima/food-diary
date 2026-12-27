import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { of, Subject, throwError } from 'rxjs';
import { beforeEach, expect, it, vi } from 'vitest';

import { ExportService } from '../../../shared/api/export.service';
import { SessionEventsService } from '../../../shared/auth/session-events.service';
import { UserFacade } from '../../../shared/lib/user.facade';
import { CYCLE_CONSENT_PURPOSE_FERTILITY_SIGNALS, CYCLE_CONSENT_PURPOSE_NUTRITION_INSIGHTS } from '../../../shared/models/cycle.data';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { PrivacyConsentFacade } from '../../../shared/privacy/privacy-consent.facade';
import { CyclesService } from '../api/cycles.service';
import type { CyclePrivacy } from '../models/cycle-privacy';
import { CyclePrivacyFacade } from './cycle-privacy.facade';

const profile: CyclePrivacy = {
    id: entityId<'cycle-profile'>('test-cycle'),
    nutritionInsightsConsentGranted: true,
    fertilitySignalsConsentGranted: false,
};
const dates = { dateFrom: '2026-01-01', dateTo: '2026-01-03' };

const cycles = { getPrivacy: vi.fn(), updateConsent: vi.fn(), deleteCycle: vi.fn() };
const downloads = { exportCycle: vi.fn(), exportSensitiveCycle: vi.fn() };
const toasts = { error: vi.fn(), success: vi.fn() };
const privacy = { state: signal({ healthAcceptedAtUtc: '2026-01-01' }), busy: signal(false), needsReload: signal(false) };
const close = vi.fn();
const open = vi.fn();
const answer = (result: unknown): void => {
    open.mockReturnValueOnce({ afterClosed: () => of(result), close });
};
beforeEach(() => {
    vi.resetAllMocks();
    cycles.getPrivacy.mockReturnValue(of(profile));
    cycles.deleteCycle.mockReturnValue(of(undefined));
    downloads.exportCycle.mockReturnValue(of(undefined));
    downloads.exportSensitiveCycle.mockReturnValue(of(undefined));
    privacy.state.set({ healthAcceptedAtUtc: '2026-01-01' });
    privacy.needsReload.set(false);
    TestBed.configureTestingModule({
        providers: [
            CyclePrivacyFacade,
            { provide: CyclesService, useValue: cycles },
            { provide: UserFacade, useValue: { user: signal({ timeZoneId: 'Europe/Moscow', hasPassword: true }) } },
            { provide: PrivacyConsentFacade, useValue: privacy },
            { provide: FdUiDialogService, useValue: { open } },
            { provide: FdUiToastService, useValue: toasts },
            { provide: ExportService, useValue: downloads },
            { provide: TranslateService, useValue: { instant: (key: string): string => key } },
        ],
    });
});

it('distinguishes a failed privacy read from an owner without a journal', () => {
    cycles.getPrivacy.mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of(null));
    const facade = TestBed.inject(CyclePrivacyFacade);
    expect(facade.failed()).toBe(true);
    facade.retry();
    expect(facade.failed()).toBe(false);
    expect(facade.profile()).toBeNull();
    facade.confirmDeletion();
    facade.openExport(false);
    facade.setFertility(true);
    expect(open).not.toHaveBeenCalled();
});

it('keeps deletion available without health consent, including cancellation and a server failure', () => {
    privacy.state.set({ healthAcceptedAtUtc: '' });
    const facade = TestBed.inject(CyclePrivacyFacade);
    facade.openExport(true);
    facade.setNutrition(false);
    expect(open).not.toHaveBeenCalled();
    expect(cycles.updateConsent).not.toHaveBeenCalled();
    answer(false);
    facade.confirmDeletion();
    expect(cycles.deleteCycle).not.toHaveBeenCalled();
    answer(true);
    cycles.deleteCycle.mockReturnValueOnce(throwError(() => new Error('offline')));
    facade.confirmDeletion();
    expect(toasts.error).toHaveBeenCalledWith('CYCLE_TRACKING.DELETE_CYCLE_FAILED');
    expect(facade.profile()).toEqual(profile);
    answer(true);
    facade.confirmDeletion();
    expect(cycles.deleteCycle).toHaveBeenCalledWith(profile.id);
    expect(facade.profile()).toBeNull();
    expect(toasts.success).toHaveBeenCalledWith('PRIVACY_CHOICES.CYCLE_DELETE_SUCCESS');
});

it('rejects duplicate actions and drops stale profile results on a session change', () => {
    const result = new Subject<CyclePrivacy>();
    cycles.getPrivacy.mockReturnValueOnce(result);
    const facade = TestBed.inject(CyclePrivacyFacade);
    facade.retry();
    expect(cycles.getPrivacy).toHaveBeenCalledTimes(1);
    TestBed.inject(SessionEventsService).notifyAuthenticated();
    result.next(profile);
    expect(facade.profile()).toBeNull();
    expect(facade.busy()).toBe(false);
});

it('dismisses a pending destructive dialog when leaving the session', () => {
    const result = new Subject<boolean>();
    open.mockReturnValueOnce({ afterClosed: () => result, close });
    const facade = TestBed.inject(CyclePrivacyFacade);
    facade.confirmDeletion();
    facade.confirmDeletion();
    expect(open).toHaveBeenCalledTimes(1);
    TestBed.inject(SessionEventsService).notifyLocalSessionInvalidating();
    expect(close).toHaveBeenCalled();
    result.next(true);
    expect(cycles.deleteCycle).not.toHaveBeenCalled();
    expect(facade.profile()).toBeNull();
});

it('requires separate permission and explicit destructive confirmation for additional data', () => {
    const facade = TestBed.inject(CyclePrivacyFacade);
    const fertility = CYCLE_CONSENT_PURPOSE_FERTILITY_SIGNALS;
    const nutrition = CYCLE_CONSENT_PURPOSE_NUTRITION_INSIGHTS;
    const consents = [fertility, nutrition].map(purpose => ({ purpose, isActive: true }));
    answer(true);
    cycles.updateConsent.mockReturnValueOnce(of({ id: profile.id, consents }));
    facade.setFertility(true);
    expect(cycles.updateConsent).toHaveBeenCalledWith(profile.id, fertility, { granted: true });
    expect(facade.profile()?.fertilitySignalsConsentGranted).toBe(true);
    answer(false);
    facade.setFertility(false);
    expect(open.mock.lastCall?.[1]).toMatchObject({ data: { danger: true, message: 'PRIVACY_CHOICES.CYCLE_FERTILITY_WARNING' } });
    expect(cycles.updateConsent).toHaveBeenCalledTimes(1);
    answer(true);
    cycles.updateConsent.mockReturnValueOnce(of({ id: profile.id, consents: [{ purpose: nutrition, isActive: true }] }));
    facade.setFertility(false);
    expect(cycles.updateConsent).toHaveBeenLastCalledWith(profile.id, fertility, { granted: false });
    expect(facade.profile()).toEqual(profile);
});

it('retains the saved comparison setting after a failure and accepts a retry', () => {
    const facade = TestBed.inject(CyclePrivacyFacade);
    cycles.updateConsent
        .mockReturnValueOnce(throwError(() => new Error('offline')))
        .mockReturnValueOnce(of({ id: profile.id, consents: [] }));
    facade.setNutrition(false);
    expect(toasts.error).toHaveBeenCalledWith('PRIVACY_CHOICES.CYCLE_SAVE_ERROR');
    expect(facade.profile()).toEqual(profile);
    facade.setNutrition(false);
    expect(facade.profile()?.nutritionInsightsConsentGranted).toBe(false);
    expect(open).not.toHaveBeenCalled();
    answer(false);
    facade.setNutrition(true);
    expect(facade.profile()?.nutritionInsightsConsentGranted).toBe(false);
});

it('only forwards a password to an explicitly confirmed sensitive export', () => {
    const facade = TestBed.inject(CyclePrivacyFacade);
    answer(null);
    facade.openExport(false);
    expect(downloads.exportCycle).not.toHaveBeenCalled();
    answer(dates);
    facade.openExport(true);
    expect(downloads.exportSensitiveCycle).not.toHaveBeenCalled();
    const currentPassword = 'test-value';
    const range = { ...dates, timeZoneOffsetMinutes: -new Date().getTimezoneOffset() };
    answer({ ...dates, currentPassword });
    facade.openExport(false);
    expect(downloads.exportCycle).toHaveBeenCalledWith(range);
    answer({ ...dates, currentPassword });
    facade.openExport(true);
    expect(downloads.exportSensitiveCycle).toHaveBeenCalledWith({ ...range, currentPassword });
    expect(facade.busy()).toBe(false);
});

it('rejects a foreign consent response and treats absent consents as inactive', () => {
    const facade = TestBed.inject(CyclePrivacyFacade);
    cycles.updateConsent.mockReturnValueOnce(of({ id: 'foreign' })).mockReturnValueOnce(of({ id: profile.id }));
    facade.setNutrition(false);
    expect(facade.profile()).toEqual(profile);
    facade.setNutrition(false);
    expect(facade.profile()).toEqual({ ...profile, nutritionInsightsConsentGranted: false });
});
