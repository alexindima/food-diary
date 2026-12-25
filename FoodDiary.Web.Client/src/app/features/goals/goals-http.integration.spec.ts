import { HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastRef, FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { environment } from '../../../environments/environment';
import { stubScrollIntoView } from '../../../testing/dom-testing';
import { provideTranslateTesting } from '../../../testing/translate-testing.module';
import { UserService } from '../../shared/api/user.service';
import { SessionEventsService } from '../../shared/auth/session-events.service';
import type { GoalsResponse } from '../../shared/models/goals.data';
import { entityId } from '../../shared/models/semantics/entity-id';
import type { User } from '../../shared/models/user.data';
import { BrowserStorageService } from '../../shared/platform/browser-storage.service';
import { NutritionDataInvalidationService } from '../../shared/state/nutrition-data-invalidation.service';
import goalsRoutes from './goals.routes';

@Component({ template: '<h1>Diary history</h1>', changeDetection: ChangeDetectionStrategy.OnPush })
class GoalsDepartureComponent {}

const GOALS_API = environment.apiUrls.goals;
const USER_INFO_API = `${environment.apiUrls.users}/info`;
const WEIGHT_GOAL_API = `${environment.apiUrls.users}/desired-weight`;
const WAIST_GOAL_API = `${environment.apiUrls.users}/desired-waist`;
const GOALS_URL = '/goals';
const DEPARTURE_URL = '/history';
const GOALS = {
    dailyCalorieTarget: 2000,
    waterGoal: 2000,
    desiredWeightKg: 72,
    desiredWaistCm: 82,
    revision: '1',
    calorieCyclingEnabled: false,
} satisfies GoalsResponse;
const USER = {
    id: entityId<'user'>('goals-http-user'),
    email: null,
    hasPassword: true,
    isActive: true,
    isEmailConfirmed: true,
    pushNotificationsEnabled: true,
    fastingPushNotificationsEnabled: false,
    socialPushNotificationsEnabled: false,
    fastingCheckInReminderHours: 12,
    fastingCheckInFollowUpReminderHours: 20,
} satisfies User;
const SAVED_CALORIES = 2400;
const SAVED_WATER = 2300;
const UNSAVED_WATER = 2600;
const QUICK_WATER_TARGET = 2500;
const toastSuccess = vi.fn<FdUiToastService['success']>();
const toastError = vi.fn<FdUiToastService['error']>();
const RETRY_OPTIONS = { action: 'GOALS_PAGE.RETRY', duration: 0 };
let retry: FdUiToastRef;
let http: HttpTestingController;

beforeEach(() => {
    toastSuccess.mockClear();
    retry = new FdUiToastRef(vi.fn());
    toastError.mockClear().mockReturnValue(retry);
    vi.stubGlobal(
        'matchMedia',
        vi.fn(() => ({ matches: false })),
    );
    TestBed.configureTestingModule({
        providers: [
            provideRouter([
                { path: 'goals', children: goalsRoutes },
                { path: 'history', component: GoalsDepartureComponent },
            ]),
            provideTranslateTesting({ lang: 'en', fallbackLang: 'en' }),
            provideHttpClient(),
            provideHttpClientTesting(),
            { provide: BrowserStorageService, useValue: { getItem: (): null => null, setItem: vi.fn() } },
            { provide: FdUiToastService, useValue: { success: toastSuccess, error: toastError } },
        ],
    });
    http = TestBed.inject(HttpTestingController);
});

afterEach(() => {
    TestBed.inject(FdUiDialogService).closeAll();
    vi.unstubAllGlobals();
    http.verify();
});

describe('Ownership of a submitted goal save after leaving the editor', () => {
    it.each(['accepted', 'rejected'] as const)('leaves the next screen quiet when the earlier save is %s', async outcome => {
        const harness = await openGoalsAsync();
        const editor = page(harness);
        const water = input(editor, '#goals-editor-water');
        setNumber(water, SAVED_WATER);
        harness.detectChanges();
        const pendingSave = goalWrite({ waterGoal: SAVED_WATER });

        water.focus();
        editNumber(water, UNSAVED_WATER);
        // Ordinary navigation waits for autosave. An ended session can still leave with a request in flight.
        await TestBed.inject(SessionEventsService).runSessionEndNavigationAsync(async () =>
            TestBed.inject(Router).navigateByUrl(DEPARTURE_URL),
        );
        expect(page(harness).textContent).toContain('Diary history');
        expect(pendingSave.cancelled).toBe(false);

        if (outcome === 'accepted') {
            acceptSave(pendingSave, { ...GOALS, waterGoal: SAVED_WATER });
            expect(TestBed.inject(UserService).user()?.waterGoal).toBe(SAVED_WATER);
        } else {
            rejectSave(pendingSave);
            http.expectNone(USER_INFO_API);
        }
        await harness.fixture.whenStable();
        harness.detectChanges();

        const expectedMutations = Number(outcome === 'accepted');
        expect(TestBed.inject(NutritionDataInvalidationService).dashboardVersion()).toBe(expectedMutations);
        expect(TestBed.inject(NutritionDataInvalidationService).statisticsVersion()).toBe(expectedMutations);
        expect(page(harness).textContent).toContain('Diary history');
        expect(toastSuccess).not.toHaveBeenCalled();
        expect(toastError).not.toHaveBeenCalled();
    });
});

it('keeps the native goal draft when Save and Leave fails and leaves only after a successful HTTP retry', async () => {
    const harness = await openGoalsAsync();
    const editor = page(harness);
    const calories = input(editor, '#goals-editor-calories');
    setNumber(calories, SAVED_CALORIES);
    const router = TestBed.inject(Router);

    rejectSave(goalWrite({ dailyCalorieTarget: SAVED_CALORIES }));
    await harness.fixture.whenStable();
    expect(toastError).toHaveBeenCalledExactlyOnceWith('GOALS_PAGE.STATUS_ERROR', RETRY_OPTIONS);
    const failedDeparture = router.navigateByUrl(DEPARTURE_URL);
    await chooseDepartureAsync(harness, '.unsaved-changes-dialog__action--primary button');
    rejectSave(goalWrite({ dailyCalorieTarget: SAVED_CALORIES }));
    await expect(failedDeparture).resolves.toBe(false);
    harness.detectChanges();

    expect(router.url).toBe(GOALS_URL);
    expect(calories.value).toBe(String(SAVED_CALORIES));
    expect(editor.querySelector('fd-unsaved-changes-bar')).toBeNull();
    expect(toastError).toHaveBeenCalledTimes(2);
    http.expectNone(USER_INFO_API);

    const retryDeparture = router.navigateByUrl(DEPARTURE_URL);
    await chooseDepartureAsync(harness, '.unsaved-changes-dialog__action--primary button');
    acceptSave(goalWrite({ dailyCalorieTarget: SAVED_CALORIES }), { ...GOALS, dailyCalorieTarget: SAVED_CALORIES });
    await expect(retryDeparture).resolves.toBe(true);
    harness.detectChanges();

    expect(TestBed.inject(UserService).user()?.dailyCalorieTarget).toBe(SAVED_CALORIES);
    expect(TestBed.inject(NutritionDataInvalidationService).dashboardVersion()).toBe(1);
    expect(toastSuccess).not.toHaveBeenCalled();
    expect(page(harness).textContent).toContain('Diary history');
});

it('keeps both clear drafts after a rejected PATCH and retries them in a single edit', async () => {
    const harness = await openGoalsAsync();
    const editor = page(harness);
    const weight = input(editor, '#goals-editor-weight');
    const waist = input(editor, '#goals-editor-waist');
    setNumber(weight, '');
    const firstWrite = goalWrite({ desiredWeightKg: null });
    setNumber(waist, '');
    harness.detectChanges();

    const cleared = { desiredWeightKg: null, desiredWaistCm: null };
    http.expectNone({ method: 'PATCH', url: `${GOALS_API}?expectedRevision=1` });
    http.expectNone(WEIGHT_GOAL_API);
    http.expectNone(WAIST_GOAL_API);
    rejectSave(firstWrite);
    await harness.fixture.whenStable();
    harness.detectChanges();

    http.expectNone(USER_INFO_API);
    expect(toastSuccess).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledExactlyOnceWith('GOALS_PAGE.STATUS_ERROR', RETRY_OPTIONS);
    expect(weight.valueAsNumber).toBe(0);
    expect(waist.valueAsNumber).toBe(0);
    expect(editor.querySelector('fd-unsaved-changes-bar')).toBeNull();

    // The user can click Retry on the next event loop turn after the failed request settles.
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    retry.notifyAction();
    acceptSave(goalWrite(cleared), { ...GOALS, ...cleared, revision: '2' });
    http.expectNone(WEIGHT_GOAL_API);
    http.expectNone(WAIST_GOAL_API);
    await harness.fixture.whenStable();
    harness.detectChanges();

    expect(toastSuccess).not.toHaveBeenCalled();
    expect(editor.querySelector('fd-unsaved-changes-bar')).toBeNull();
    await harness.navigateByUrl(DEPARTURE_URL, GoalsDepartureComponent);
    await harness.navigateByUrl(GOALS_URL);
    http.expectOne({ method: 'GET', url: GOALS_API }).flush({ ...GOALS, ...cleared });
    acceptMeasurements();
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(input(page(harness), '#goals-editor-weight').valueAsNumber).toBe(0);
    expect(input(page(harness), '#goals-editor-waist').valueAsNumber).toBe(0);
});

it('keeps the saved low-carb preset values and sends only water on the next edit', async () => {
    stubScrollIntoView();
    const harness = await openGoalsAsync();
    const editor = page(harness);
    button(editor, '.goals-editor-nutrition__preset button[aria-haspopup="listbox"]').click();
    harness.detectChanges();
    const option = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="listbox"] [role="option"]')).find(
        item => item.textContent.trim() === 'GOALS_PAGE.MACRO_PRESET_LOW_CARB',
    );
    if (option === undefined) {
        throw new Error('Low-carb macro preset is missing');
    }
    option.click();
    harness.detectChanges();

    const macros = { proteinTarget: 250, fatTarget: 66.67, carbTarget: 100 };
    const saved = { ...GOALS, ...macros, revision: '2' };
    expect(input(editor, '#goals-editor-protein').valueAsNumber).toBe(macros.proteinTarget);
    acceptSave(await vi.waitFor(() => goalWrite(macros)), saved);
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(input(editor, '#goals-editor-protein').valueAsNumber).toBe(macros.proteinTarget);

    setNumber(input(editor, '#goals-editor-water'), QUICK_WATER_TARGET);
    harness.detectChanges();
    const patch = await vi.waitFor(() => goalWrite({ waterGoal: QUICK_WATER_TARGET }, saved.revision));
    acceptSave(patch, { ...saved, waterGoal: QUICK_WATER_TARGET, revision: '3' });
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(input(editor, '#goals-editor-protein').valueAsNumber).toBe(macros.proteinTarget);
    expect(input(editor, '#goals-editor-water').valueAsNumber).toBe(QUICK_WATER_TARGET);
    expect(editor.querySelector('fd-unsaved-changes-bar')).toBeNull();
});

it('blocks an invalid water target until the user selects a valid visible preset', async () => {
    const harness = await openGoalsAsync();
    const editor = page(harness);
    const water = input(editor, '#goals-editor-water');
    setNumber(water, -1);
    harness.detectChanges();

    expect(water.getAttribute('aria-invalid')).toBe('true');
    expect(editor.querySelector('#goals-editor-water-error')?.textContent).toContain('GOALS_PAGE.EDITOR.NUMBER_RANGE');
    expect(editor.querySelector('fd-unsaved-changes-bar')).toBeNull();
    http.expectNone({ method: 'PATCH', url: `${GOALS_API}?expectedRevision=1` });

    const preset = button(editor, '.goals-editor-quick-values fd-ui-button:nth-child(3) button');
    expect(preset.textContent).toContain('2,500');
    preset.click();
    harness.detectChanges();
    expect(water.valueAsNumber).toBe(QUICK_WATER_TARGET);
    expect(water.getAttribute('aria-invalid')).toBe('false');
    expect(editor.querySelector('#goals-editor-water-error')).toBeNull();
    acceptSave(await vi.waitFor(() => goalWrite({ waterGoal: QUICK_WATER_TARGET })), { ...GOALS, waterGoal: QUICK_WATER_TARGET });
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(toastSuccess).not.toHaveBeenCalled();
    expect(editor.querySelector('fd-unsaved-changes-bar')).toBeNull();
});

async function openGoalsAsync(): Promise<RouterTestingHarness> {
    const harness = await RouterTestingHarness.create(GOALS_URL);
    http.expectOne({ method: 'GET', url: GOALS_API }).flush(GOALS);
    acceptMeasurements();
    await harness.fixture.whenStable();
    harness.detectChanges();
    return harness;
}

function acceptMeasurements(): void {
    http.expectOne({ method: 'GET', url: `${environment.apiUrls.weights}/latest` }).flush({ weightKg: GOALS.desiredWeightKg });
    http.expectOne({ method: 'GET', url: `${environment.apiUrls.waists}/latest` }).flush({ circumferenceCm: GOALS.desiredWaistCm });
}

function goalWrite(expected: Partial<GoalsResponse>, revision = GOALS.revision): TestRequest {
    const request = http.expectOne({ method: 'PATCH', url: `${GOALS_API}?expectedRevision=${revision}` });
    expect(request.request.body).toEqual(expected);
    return request;
}

function acceptSave(request: TestRequest, response: GoalsResponse): void {
    request.flush(response);
    acceptUserRefresh(response);
}

function acceptUserRefresh(response: GoalsResponse): void {
    http.expectOne({ method: 'GET', url: USER_INFO_API }).flush({
        ...USER,
        dailyCalorieTarget: response.dailyCalorieTarget,
        calories: response.dailyCalorieTarget,
        waterGoal: response.waterGoal,
        desiredWeightKg: response.desiredWeightKg,
        desiredWaistCm: response.desiredWaistCm,
    });
}

function rejectSave(request: TestRequest): void {
    request.flush(null, { status: HttpStatusCode.ServiceUnavailable, statusText: 'Service Unavailable' });
}

function page(harness: RouterTestingHarness): HTMLElement {
    const root = harness.routeNativeElement;
    if (root === null) {
        throw new Error('Expected a rendered goals route');
    }
    return root;
}

function button(host: ParentNode, selector: string): HTMLButtonElement {
    const control = host.querySelector(selector);
    if (!(control instanceof HTMLButtonElement)) {
        throw new Error(`Expected the goals button ${selector}`);
    }
    return control;
}

function input(host: ParentNode, selector: string): HTMLInputElement {
    const control = host.querySelector(selector);
    if (!(control instanceof HTMLInputElement)) {
        throw new Error(`Expected the goals input ${selector}`);
    }
    return control;
}

function setNumber(control: HTMLInputElement, value: number | ''): void {
    control.focus();
    editNumber(control, value);
    control.blur();
}

function editNumber(control: HTMLInputElement, value: number | ''): void {
    control.value = String(value);
    control.dispatchEvent(new Event('input', { bubbles: true }));
}

async function chooseDepartureAsync(harness: RouterTestingHarness, selector: string): Promise<void> {
    const action = await vi.waitFor(() => {
        harness.detectChanges();
        return button(document, `fd-unsaved-changes-dialog ${selector}`);
    });
    action.click();
}
