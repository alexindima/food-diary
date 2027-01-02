import { HttpErrorResponse, type HttpInterceptorFn, HttpResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { NavigationEnd, provideRouter, Router, RouterOutlet, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { EMPTY, filter, firstValueFrom, of, Subject, take, throwError } from 'rxjs';
import { assert, beforeEach, describe, expect, it, type Mock, type MockInstance, onTestFinished, vi } from 'vitest';

import { requiredItem } from '../../../testing/required-item';
import { provideTranslateTesting } from '../../../testing/translate-testing.module';
import { MealCardComponent } from '../../components/shared/meal-card/meal-card';
import { AuthService } from '../../services/auth.service';
import { RecipeLookupService } from '../../shared/api/recipe-lookup.service';
import { UserService } from '../../shared/api/user.service';
import { FoodDiaryTranslationLoader } from '../../shared/i18n/food-diary-translation.loader';
import { ImageUploadFacade } from '../../shared/lib/image-upload.facade';
import type { ClientTask } from '../../shared/models/dietologist.data';
import { type ImageSelection, imageSelection } from '../../shared/models/image-upload.data';
import {
    createEmptyProductSnapshot,
    createEmptyRecipeSnapshot,
    type Meal,
    type MealAiSession,
    type MealOverview,
    MealSourceType,
    type ProductMealItem,
    type RecipeMealItem,
} from '../../shared/models/meal.data';
import type { Product } from '../../shared/models/product.data';
import { utcInstant } from '../../shared/models/semantics/date-value';
import { entityId } from '../../shared/models/semantics/entity-id';
import {
    MAXIMUM_CONSUMED_QUANTITY,
    productQuantityFromStored,
    recipeServingsFromStored,
} from '../../shared/models/semantics/meal-quantity';
import { ViewportService } from '../../shared/platform/viewport.service';
import { PrivacyConsentFacade } from '../../shared/privacy/privacy-consent.facade';
import {
    EXTERNAL_BARCODE_LOOKUP,
    INGREDIENT_PRODUCTS,
    type IngredientProducts,
    PRODUCT_PICKER,
    RECENT_PRODUCTS,
    type RecentProducts,
} from '../products/contracts/product-lookup';
import { INGREDIENT_RECIPES, type IngredientRecipes, RECIPE_PICKER } from '../recipes/contracts/recipe-lookup';
import { DIARY_TASKS, type DiaryTasks } from '../recommendations/contracts/diary-tasks';
import { DAILY_NUTRITION, type DailyNutrition } from '../statistics/contracts/daily-nutrition';
import { MealService } from './api/meal.service';
import mealsRoutes from './meals.routes';

const MEALS_URL = '/meals';
const MEAL_PHOTO_FIELD_SELECTOR = 'fd-meal-general-info fd-image-upload-field';
const MEAL_EXTRAS_SELECTOR = 'fd-meal-general-info details';
const ADD_URL = '/meals/add';
const OTHER_URL = '/home';
const PRIVACY_URL = '/privacy-settings';
const MEAL_ID = entityId<'meal'>('saved-dinner');
const MEAL_URL = `/meals/${MEAL_ID}/edit`;
const PRODUCT_ID = entityId<'product'>('apple');
const PRODUCT_AMOUNT = 150;
const CORRECTED_AMOUNT = 212.5;
const LAZY_ROUTE_TIMEOUT_MS = 5000;
const SAVED_REVISION = 'saved-meal-revision';
const REOPENED_REVISION = 'reopened-after-delete';
const ORIGINAL_NOTE = 'Dinner saved yesterday';
const DIARY: MealOverview = {
    allMeals: { data: [], page: 1, limit: 10, totalPages: 1, totalItems: 0 },
    favoriteItems: [],
    favoriteTotalCount: 0,
};

@Component({ selector: 'fd-meal-editor-test-home', template: '<h1>Home</h1>', changeDetection: ChangeDetectionStrategy.OnPush })
class MealEditorHomeComponent {}

@Component({
    selector: 'fd-meal-editor-test-privacy',
    template: '<h1>Privacy preferences</h1>',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
class MealEditorPrivacyComponent {}

type MealEditorApi = {
    [Method in 'getById' | 'queryOverview' | 'create' | 'update']: Mock<MealService[Method]>;
};

const noActiveMealPlan: HttpInterceptorFn = (request, next) =>
    request.method === 'GET' && request.url.endsWith('/meal-plans/active') ? of(new HttpResponse({ body: null })) : next(request);

function setupEditorRoutes({
    consentGranted = true,
    premium = false,
    recentProducts = [],
    tasks,
}: {
    consentGranted?: boolean;
    premium?: boolean;
    recentProducts?: Product[];
    tasks?: DiaryTasks;
} = {}): MealEditorApi {
    const api: MealEditorApi = {
        getById: vi.fn<MealService['getById']>().mockReturnValue(of(savedMeal())),
        queryOverview: vi.fn<MealService['queryOverview']>().mockReturnValue(of(DIARY)),
        create: vi.fn<MealService['create']>(),
        update: vi.fn<MealService['update']>(),
    };
    vi.stubGlobal('matchMedia', (media: string) => ({ matches: false, media }));
    const emptyPage = { data: [], page: 1, limit: 10, totalPages: 0, totalItems: 0 };
    TestBed.configureTestingModule({
        providers: [
            ...(tasks === undefined ? [] : [{ provide: DIARY_TASKS, useValue: tasks }]),
            { provide: DAILY_NUTRITION, useValue: vi.fn<DailyNutrition>().mockReturnValue(of(null)) },
            { provide: RECENT_PRODUCTS, useValue: vi.fn<RecentProducts>().mockReturnValue(of(recentProducts)) },
            { provide: PRODUCT_PICKER, useValue: { recentPortions: vi.fn().mockReturnValue(of(recentProducts)) } },
            { provide: RECIPE_PICKER, useValue: { scoped: vi.fn().mockReturnValue(of(emptyPage)) } },
            { provide: EXTERNAL_BARCODE_LOOKUP, useValue: vi.fn() },
            {
                provide: INGREDIENT_PRODUCTS,
                useValue: vi.fn<IngredientProducts>().mockReturnValue(of({ recentItems: [], allProducts: emptyPage })),
            },
            {
                provide: INGREDIENT_RECIPES,
                useValue: vi.fn<IngredientRecipes>().mockReturnValue(of({ recentItems: [], allRecipes: emptyPage })),
            },
            { provide: UserService, useValue: { user: signal({ id: 'meal-editor-user' }) } },
            provideRouter(
                [
                    { path: 'meals', children: mealsRoutes },
                    { path: 'home', component: MealEditorHomeComponent },
                    { path: 'privacy-settings', component: MealEditorPrivacyComponent },
                ],
                withComponentInputBinding(),
            ),
            provideTranslateTesting(),
            provideHttpClient(withInterceptors([noActiveMealPlan])),
            provideHttpClientTesting(),
            {
                provide: FoodDiaryTranslationLoader,
                useValue: {
                    isPublicRoute: vi.fn<FoodDiaryTranslationLoader['isPublicRoute']>().mockReturnValue(false),
                    loadApplicationTranslations: vi.fn<FoodDiaryTranslationLoader['loadApplicationTranslations']>().mockReturnValue(of({})),
                },
            },
            { provide: MealService, useValue: api },
            { provide: AuthService, useValue: { isAuthenticated: signal(true), isPremium: signal(premium), getUserId: (): null => null } },
            { provide: ViewportService, useValue: { isMobile: signal(false) } },
            {
                provide: PrivacyConsentFacade,
                useValue: {
                    ensureHealthConsentAsync: vi.fn<PrivacyConsentFacade['ensureHealthConsentAsync']>().mockResolvedValue(consentGranted),
                    failed: signal(false),
                    needsReload: signal(false),
                },
            },
        ],
    });
    const dialogs = TestBed.inject(FdUiDialogService);
    const http = TestBed.inject(HttpTestingController);
    onTestFinished(() => {
        http.verify();
        dialogs.closeAll();
        vi.unstubAllGlobals();
    });
    return api;
}

function savedMeal(comment = ORIGINAL_NOTE, amount = PRODUCT_AMOUNT, product?: Product): Meal {
    return {
        id: MEAL_ID,
        revision: SAVED_REVISION,
        date: utcInstant('2026-05-04T15:00:00Z'),
        mealType: 'Dinner',
        comment,
        totalCalories: 80,
        totalProteins: 1,
        totalFats: 0,
        totalCarbs: 20,
        totalFiber: 3,
        totalAlcohol: 0,
        isNutritionAutoCalculated: true,
        items: [
            {
                id: entityId<'meal-item'>('apple-portion'),
                mealId: MEAL_ID,
                amount: productQuantityFromStored(amount),
                sourceType: MealSourceType.Product,
                product: product ?? { ...createEmptyProductSnapshot(), id: PRODUCT_ID, name: 'Green apple' },
                recipe: null,
            },
        ],
        aiSessions: [],
    };
}

function dinnerTask(day: string): ClientTask {
    return {
        id: entityId<'client-task'>('dinner-photo'),
        dietologistUserId: entityId<'user'>('dietitian'),
        clientUserId: entityId<'user'>('meal-editor-user'),
        title: 'Photo of dinner',
        details: null,
        dueAtUtc: null,
        createdAtUtc: utcInstant('2026-04-15T13:00:00Z'),
        statusChangedAtUtc: null,
        status: 'Open',
        isOverdue: false,
        canChangeStatus: true,
        canViewMeals: false,
        mealType: 'Dinner',
        mealDate: day,
        requiresPhoto: true,
    };
}

function undoTaskCompletion(): void {
    const toast = TestBed.inject(FdUiToastService);
    const undo = toast.toasts().find(value => value.action === 'MEAL_TASK_CONFIRM.UNDO');
    assert.isDefined(undo);
    toast.triggerAction(undo.id);
}

const completedAt = utcInstant('2026-04-16T19:00:00.123456Z');

function taskApi(task: ClientTask): DiaryTasks {
    return {
        changed$: EMPTY,
        getTask: vi.fn(() => of(task)),
        getDay: vi.fn(() => of([])),
        complete: vi.fn(() => of<ClientTask>({ ...task, linkedMealId: MEAL_ID, status: 'Completed', statusChangedAtUtc: completedAt })),
        reopen: vi.fn(() => of(task)),
    };
}

describe('Meal editor navigation between diary tasks and reminders', () => {
    const day = '2026-04-16';
    const task = dinnerTask(day);

    it('guards the task draft before replacing it with a reminder for another day', { timeout: 30000 }, async () => {
        const tasks = taskApi(task);
        const product = { ...createEmptyProductSnapshot(), id: PRODUCT_ID, name: 'Apple', preferredPortionAmount: PRODUCT_AMOUNT };
        const api = setupEditorRoutes({ tasks, recentProducts: [product] });
        const router = TestBed.inject(Router);
        const harness = await RouterTestingHarness.create();
        const original = `${ADD_URL}?dateFrom=${day}&dateTo=${day}&taskId=${task.id}&mealType=DINNER`;
        const reminder = `${ADD_URL}?dateFrom=2026-04-15&dateTo=2026-04-15`;
        await router.navigateByUrl(original, { state: { mealType: 'DINNER' } });
        harness.detectChanges();
        const editor = requireEditor(harness, 'fd-meal-add');
        expect(editor.querySelector('fd-meal-task-banner')?.textContent).toContain(task.title);
        changeComment(commentInput(editor), 'Keep my dinner');
        harness.detectChanges();

        const stay = router.navigateByUrl(reminder);
        await chooseDepartureAsync(harness, 'UNSAVED_CHANGES.STAY');
        await expect(stay).resolves.toBe(false);
        expect(router.url).toBe(original);
        expect(commentInput(editor).value).toBe('Keep my dinner');

        const discard = router.navigateByUrl(reminder);
        await chooseDepartureAsync(harness, 'UNSAVED_CHANGES.DISCARD');
        await expect(discard).resolves.toBe(true);
        harness.detectChanges();
        expect(router.url).toBe(reminder);
        expect(editor.querySelector('fd-meal-task-banner')).toBeNull();
        expect(commentInput(editor).value).toBe('');
        selectMealEditorTime(editor, '08:15');
        const recent = editor.querySelector<HTMLButtonElement>('.meal-recent button');
        assert.isNotNull(recent);
        recent.click();
        harness.detectChanges();
        const date = new Date('2026-04-15T08:15:00');
        api.create.mockReturnValueOnce(of({ ...savedMeal(), date: utcInstant(date.toISOString()) }));
        nativeEditorButton(editor, 'MEAL_MANAGE.SAVE_BUTTON').click();
        await vi.waitFor(() => {
            expect(api.create).toHaveBeenCalledOnce();
        });
        expect(requiredItem(api.create.mock.calls, 0)[0]).toMatchObject({ date, mealType: 'BREAKFAST' });
        expect(tasks.getTask).toHaveBeenCalledExactlyOnceWith(task.id);
        expect(tasks.complete).not.toHaveBeenCalled();
    });

    it.each([ADD_URL, MEAL_URL])('refreshes the task on %s only when its identity changes', async url => {
        const tasks = taskApi(task);
        setupEditorRoutes({ tasks });
        const harness = await RouterTestingHarness.create(url);
        const withTask = `${url}?taskId=${task.id}`;
        await harness.navigateByUrl(withTask);
        const editor = requireEditor(harness, url === ADD_URL ? 'fd-meal-add' : 'fd-meal-edit');
        expect(editor.querySelector('fd-meal-task-banner')?.textContent).toContain(task.title);
        const form = editor.querySelector('fd-meal-manage-form');
        assert.isNotNull(form);
        await harness.navigateByUrl(`${withTask}&notificationId=other`);
        expect(editor.querySelector('fd-meal-manage-form')).toBe(form);
        await harness.navigateByUrl(url);
        expect(editor.querySelector('fd-meal-task-banner')).toBeNull();
        expect(tasks.getTask).toHaveBeenCalledExactlyOnceWith(task.id);
    });
});

describe('Dietitian task from the meal editor', () => {
    const day = '2026-04-16';
    const task = dinnerTask(day);
    const saved = { ...savedMeal(), date: utcInstant(new Date(`${day}T18:15:00`).toISOString()), imageUrl: '/dinner.png' };

    it('resolves the task, saves once, then explicitly completes and reopens only that revision', { timeout: 30000 }, async () => {
        const tasks = taskApi(task);
        const product = { ...createEmptyProductSnapshot(), id: PRODUCT_ID, name: 'Apple', preferredPortionAmount: PRODUCT_AMOUNT };
        const api = setupEditorRoutes({ tasks, recentProducts: [product] });
        const save = new Subject<Meal>();
        api.create.mockReturnValueOnce(save);
        const harness = await RouterTestingHarness.create(`${ADD_URL}?taskId=${task.id}&mealType=BREAKFAST`);
        const editor = requireEditor(harness, 'fd-meal-add');
        expect(tasks.getTask).toHaveBeenCalledWith(task.id);
        expect(editor.querySelector('fd-meal-task-banner')?.textContent).toContain(task.title);
        expect(editor.querySelector<HTMLDetailsElement>(MEAL_EXTRAS_SELECTOR)?.open).toBe(true);
        selectMealEditorTime(editor, '18:15');
        const recent = editor.querySelector<HTMLButtonElement>('.meal-recent button');
        assert.isNotNull(recent);
        recent.click();
        harness.detectChanges();
        nativeEditorButton(editor, 'MEAL_MANAGE.SAVE_BUTTON').click();
        await vi.waitFor(() => {
            expect(api.create).toHaveBeenCalledOnce();
        });
        expect(requiredItem(api.create.mock.calls, 0)[0]).toMatchObject({ mealType: 'DINNER', date: new Date(saved.date) });
        expect(document.querySelector('fd-meal-task-confirmation')).toBeNull();
        const diaryReady = firstValueFrom(TestBed.inject(Router).events.pipe(filter(event => event instanceof NavigationEnd)));
        save.next(saved);
        save.complete();
        await diaryReady;
        const dialog = await vi.waitFor(
            () => {
                harness.detectChanges();
                const element = document.querySelector('fd-meal-task-confirmation');
                assert.isNotNull(element);
                return element;
            },
            { timeout: LAZY_ROUTE_TIMEOUT_MS },
        );
        expect(dialog.querySelector('header h2')?.textContent).toContain('MEAL_TASK_CONFIRM.SAVED');
        expect(dialog.textContent).toContain('MEAL_TASK_CONFIRM.PRIVATE');
        expect(dialog.textContent).toContain('Green apple');
        expect(tasks.complete).not.toHaveBeenCalled();
        expect(TestBed.inject(Router).url).toBe(`${MEALS_URL}?dateFrom=${day}&dateTo=${day}`);
        nativeEditorButton(dialog, 'MEAL_TASK_CONFIRM.COMPLETE').click();
        await vi.waitFor(() => {
            expect(tasks.complete).toHaveBeenCalledExactlyOnceWith(task.id, MEAL_ID, null);
        });
        undoTaskCompletion();
        expect(tasks.reopen).toHaveBeenCalledExactlyOnceWith(task.id, completedAt);
        expect(api.create).toHaveBeenCalledOnce();
        expect(api.update).not.toHaveBeenCalled();
    });

    it('keeps a meal without the requested photo and leaves the task open', async () => {
        const tasks = taskApi(task);
        const api = setupEditorRoutes({ tasks });
        const current = { ...saved, imageUrl: null };
        api.getById.mockReturnValueOnce(of(current));
        api.update.mockReturnValueOnce(of(current));
        const harness = await RouterTestingHarness.create(`${MEAL_URL}?taskId=${task.id}`);
        const editor = requireEditor(harness, 'fd-meal-edit');
        expect(editor.querySelector('fd-meal-task-banner')?.textContent).toContain('MEAL_TASK_CONFIRM.ADD_PHOTO');
        nativeEditorButton(editor, 'MEAL_MANAGE.SAVE_BUTTON').click();
        await waitForDiaryAsync(harness);
        expect(api.update).toHaveBeenCalledOnce();
        expect(tasks.complete).not.toHaveBeenCalled();
        expect(document.querySelector('fd-meal-task-confirmation')).toBeNull();
    });
});

describe('Meal editor navigation during activation', () => {
    let api: MealEditorApi;
    let harness: RouterTestingHarness;

    beforeEach(async () => {
        api = setupEditorRoutes();
        harness = await RouterTestingHarness.create(MEALS_URL);
        expect(harness.routeNativeElement?.querySelector('fd-meal-list')).toBeInstanceOf(HTMLElement);
    });

    it.each([ADD_URL, MEAL_URL])('allows leaving %s when another navigation starts during activation', async url => {
        const router = TestBed.inject(Router);
        const host = harness.fixture.debugElement;
        const outlet = host.query(By.css('fd-meal-container router-outlet')).injector.get(RouterOutlet);
        const activated = vi.fn();
        let departure: Promise<boolean> | undefined;
        const subscription = outlet.activateEvents.pipe(take(1)).subscribe(() => {
            activated({
                active: outlet.isActivated,
                path: outlet.activatedRoute.snapshot.routeConfig?.path,
                entering: router.currentNavigation()?.extractedUrl.toString(),
                formCount: host.queryAll(By.css('fd-meal-manage-form')).length,
            });
            departure = router.navigateByUrl(OTHER_URL);
        });
        onTestFinished(() => {
            subscription.unsubscribe();
        });

        await router.navigateByUrl(url);
        expect(activated).toHaveBeenCalledExactlyOnceWith({
            active: true,
            path: url === ADD_URL ? 'add' : ':id/edit',
            entering: url,
            // The keyed add draft mounts on first render, after the outlet's activation event.
            formCount: url === ADD_URL ? 0 : 1,
        });
        await expect(departure).resolves.toBe(true);
        harness.detectChanges();

        expect(router.url).toBe(OTHER_URL);
        expect(harness.routeNativeElement?.textContent).toContain('Home');
        expect(api.create).not.toHaveBeenCalled();
        expect(api.update).not.toHaveBeenCalled();
    });
});

describe('Routed meal type after changing the local time', () => {
    const breakfastTime = '08:15';

    it.each([
        { url: ADD_URL, initial: 'LUNCH', after: 'BREAKFAST' },
        { url: `${ADD_URL}?mealType=DINNER`, initial: 'DINNER', after: 'DINNER' },
    ])('uses the expected type for $url when the clock selection changes', async ({ url, initial, after }) => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-05-04T13:00:00'));
        onTestFinished(() => {
            vi.useRealTimers();
        });
        setupEditorRoutes();
        const harness = await RouterTestingHarness.create(url);
        const editor = requireEditor(harness, 'fd-meal-add');
        const typeControl = (): Element | null => editor.querySelector('fd-ui-segmented-toggle [aria-checked="true"]');
        expect(typeControl()?.textContent).toContain(`MEAL_TYPES.${initial}`);

        selectMealEditorTime(editor, breakfastTime);
        harness.detectChanges();
        expect(typeControl()?.textContent).toContain(`MEAL_TYPES.${after}`);
    });

    it('retains the saved meal type and dirty note across a query change and a new time', async () => {
        const api = setupEditorRoutes();
        api.update.mockReturnValueOnce(of(savedMeal()));
        const harness = await RouterTestingHarness.create(MEAL_URL);
        const editor = requireEditor(harness, 'fd-meal-edit');
        const changedNote = 'Dinner remains dinner at another time';
        changeComment(commentInput(editor), changedNote);
        harness.detectChanges();

        await harness.navigateByUrl(`${MEAL_URL}?mealType=BREAKFAST`);
        expect(requireEditor(harness, 'fd-meal-edit')).toBe(editor);
        expect(commentInput(editor).value).toBe(changedNote);
        expect(api.getById).toHaveBeenCalledExactlyOnceWith(MEAL_ID);

        selectMealEditorTime(editor, breakfastTime);
        harness.detectChanges();
        expect(editor.querySelector('fd-ui-segmented-toggle [aria-checked="true"]')?.textContent).toContain('MEAL_TYPES.DINNER');
        nativeEditorButton(editor, 'MEAL_MANAGE.SAVE_BUTTON').click();
        await waitForDiaryAsync(harness);
        const expectedDate = new Date(savedMeal().date);
        const [hour, minute] = breakfastTime.split(':').map(Number);
        assert.isDefined(hour);
        expectedDate.setHours(hour, minute, 0, 0);
        expect(api.update).toHaveBeenCalledExactlyOnceWith(
            MEAL_ID,
            expect.objectContaining({ mealType: 'DINNER', comment: changedNote, date: expectedDate }),
            SAVED_REVISION,
        );
    });
});

const mealClockGap = new Map([
    ['America/Los_Angeles', { savedUtc: '2026-03-08T09:30:00.000Z', correctedUtc: '2026-03-08T10:30:00.000Z' }],
    ['Asia/Tbilisi', { savedUtc: '2005-03-26T22:30:00.000Z', correctedUtc: '2005-03-26T23:30:00.000Z' }],
]).get(new Intl.DateTimeFormat().resolvedOptions().timeZone);
if (mealClockGap !== undefined) {
    it('shows the nonexistent native local time error and saves the corrected instant', async () => {
        const api = setupEditorRoutes();
        const message = 'This time does not exist on this date in your time zone. Choose another time.';
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', { MEAL_MANAGE: { NONEXISTENT_TIME: message } });
        await firstValueFrom(translate.use('en'));
        const original = { ...savedMeal(), date: utcInstant(mealClockGap.savedUtc) };
        api.getById.mockReturnValueOnce(of(original));
        api.update.mockReturnValueOnce(of({ ...original, date: utcInstant(mealClockGap.correctedUtc) }));

        const harness = await RouterTestingHarness.create(MEAL_URL);
        const editor = requireEditor(harness, 'fd-meal-edit');
        const time = editor.querySelector<HTMLInputElement>('fd-ui-time-input input[role="combobox"]');
        expect(time?.value).toBe('01:30');
        const save = nativeEditorButton(editor, 'MEAL_MANAGE.SAVE_BUTTON');

        selectMealEditorTime(editor, '02:30');
        harness.detectChanges();
        expect(save.disabled).toBe(false);
        save.click();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(editor.querySelector('fd-ui-time-input [role="alert"]')?.textContent.trim()).toBe(message);
        });
        expect(time?.getAttribute('aria-invalid')).toBe('true');
        expect(time?.value).toBe('02:30');
        expect(api.update).not.toHaveBeenCalled();
        expect(TestBed.inject(Router).url).toBe(MEAL_URL);

        selectMealEditorTime(editor, '03:30');
        harness.detectChanges();
        expect(editor.querySelector('fd-ui-time-input [role="alert"]')).toBeNull();
        save.click();
        await waitForDiaryAsync(harness);
        expect(api.update).toHaveBeenCalledExactlyOnceWith(
            MEAL_ID,
            expect.objectContaining({ date: new Date(mealClockGap.correctedUtc), mealType: 'DINNER', comment: ORIGINAL_NOTE }),
            SAVED_REVISION,
        );
    });
}

describe('Routed meal editor inline hunger and satiety', () => {
    it('updates hunger and clears an existing satiety answer through the inline controls', async () => {
        const before = 2;
        const after = 3;
        const changedBefore = 4;
        const meal: Meal = { ...savedMeal(), preMealSatietyLevel: before, postMealSatietyLevel: after };
        const api = setupEditorRoutes();
        api.getById.mockReturnValueOnce(of(meal));
        api.update.mockReturnValueOnce(of({ ...meal, preMealSatietyLevel: changedBefore, postMealSatietyLevel: null }));
        const harness = await RouterTestingHarness.create(MEAL_URL);
        const editor = requireEditor(harness, 'fd-meal-edit');
        const beforeLabel = 'HUNGER_BEFORE_SCALE.LEVEL_2.TITLE';
        const afterLabel = 'SATIETY_AFTER_SCALE.LEVEL_3.TITLE';
        const changedBeforeLabel = 'HUNGER_BEFORE_SCALE.LEVEL_4.TITLE';
        expect(satietyOption(editor, beforeLabel).getAttribute('aria-checked')).toBe('true');
        expect(satietyOption(editor, afterLabel).getAttribute('aria-checked')).toBe('true');

        satietyOption(editor, changedBeforeLabel).click();
        nativeEditorButton(editor, 'MEAL_DETAILS.CLEAR_SATIETY').click();
        harness.detectChanges();
        expect(satietyOption(editor, changedBeforeLabel).getAttribute('aria-checked')).toBe('true');
        expect(satietyOption(editor, afterLabel).getAttribute('aria-checked')).toBe('false');

        nativeEditorButton(editor, 'MEAL_MANAGE.SAVE_BUTTON').click();
        await waitForDiaryAsync(harness);
        expect(api.update).toHaveBeenCalledExactlyOnceWith(
            MEAL_ID,
            expect.objectContaining({
                preMealSatietyLevel: changedBefore,
                postMealSatietyLevel: null,
                items: [expect.objectContaining({ productId: PRODUCT_ID, amount: PRODUCT_AMOUNT })],
            }),
            SAVED_REVISION,
        );
    });
});

describe('Production lazy meal editors', () => {
    it('passes the resolved meal into the edit form and saves the native change on that meal', async () => {
        const api = setupEditorRoutes();
        const update = new Subject<Meal>();
        api.update.mockReturnValueOnce(update);
        const harness = await RouterTestingHarness.create(MEAL_URL);
        expect(api.getById).toHaveBeenCalledExactlyOnceWith(MEAL_ID);
        const editor = requireEditor(harness, 'fd-meal-edit');
        const note = 'Updated only the dinner note';
        const comment = commentInput(editor);
        expect(comment.value).toBe(ORIGINAL_NOTE);
        expect(editor.textContent).toContain('Green apple');
        changeComment(comment, note);
        harness.detectChanges();
        const save = nativeEditorButton(editor, 'MEAL_MANAGE.SAVE_BUTTON');
        expect(save.disabled).toBe(false);
        save.click();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(api.update).toHaveBeenCalledExactlyOnceWith(
                MEAL_ID,
                expect.objectContaining({
                    comment: note,
                    items: [expect.objectContaining({ productId: PRODUCT_ID, amount: PRODUCT_AMOUNT })],
                }),
                SAVED_REVISION,
            );
        });
        expect(TestBed.inject(Router).url).toBe(MEAL_URL);
        expect(api.create).not.toHaveBeenCalled();

        update.next(savedMeal(note));
        update.complete();
        await waitForDiaryAsync(harness);
    });

    it('keeps the native add draft on Stay and leaves only when the user discards', async () => {
        const api = setupEditorRoutes();
        const harness = await RouterTestingHarness.create(ADD_URL);
        const editor = requireEditor(harness, 'fd-meal-add');
        const comment = commentInput(editor);
        const router = TestBed.inject(Router);
        expect(comment.value).toBe('');
        changeComment(comment, 'Keep this new note until confirmed');
        harness.detectChanges();

        const stay = router.navigateByUrl(OTHER_URL);
        await chooseDepartureAsync(harness, 'UNSAVED_CHANGES.STAY');
        await expect(stay).resolves.toBe(false);
        expect(router.url).toBe(ADD_URL);
        expect(comment.value).toBe('Keep this new note until confirmed');

        const discard = router.navigateByUrl(OTHER_URL);
        await chooseDepartureAsync(harness, 'UNSAVED_CHANGES.DISCARD');
        await expect(discard).resolves.toBe(true);
        expect(router.url).toBe(OTHER_URL);
        expect(harness.routeNativeElement?.textContent).toContain('Home');
        expect(api.getById).not.toHaveBeenCalled();
        expect(api.create).not.toHaveBeenCalled();
    });
});

it('adds a recent product to the filtered local day and restores the diary filters after saving', async () => {
    const day = '2026-04-16';
    const query = `dateFrom=${day}&dateTo=${day}&mealTypes=DINNER`;
    const product = { ...createEmptyProductSnapshot(), id: PRODUCT_ID, name: 'Green apple', preferredPortionAmount: PRODUCT_AMOUNT };
    const api = setupEditorRoutes({ recentProducts: [product] });
    const localTime = '18:15';
    const expected = new Date(`${day}T${localTime}:00`);
    const saved = { ...savedMeal(), date: utcInstant(expected.toISOString()) };
    api.create.mockReturnValueOnce(of(saved));
    const harness = await RouterTestingHarness.create(`${ADD_URL}?${query}&mealType=DINNER`);
    const editor = requireEditor(harness, 'fd-meal-add');
    const save = nativeEditorButton(editor, 'MEAL_MANAGE.SAVE_BUTTON');
    expect(save.disabled).toBe(true);
    selectMealEditorTime(editor, localTime);
    const recent = editor.querySelector<HTMLButtonElement>('.meal-recent button');
    assert.isNotNull(recent);
    expect(recent.textContent).toContain(product.name);
    recent.click();
    harness.detectChanges();
    expect(manualItemRow(editor, product.name).textContent).toContain(String(PRODUCT_AMOUNT));
    expect(save.disabled).toBe(false);
    save.click();
    await vi.waitFor(
        () => {
            harness.detectChanges();
            expect(TestBed.inject(Router).url).toBe(`${MEALS_URL}?${query}`);
            expect(harness.routeNativeElement?.querySelector('fd-meal-list')).toBeInstanceOf(HTMLElement);
        },
        { timeout: LAZY_ROUTE_TIMEOUT_MS },
    );
    expect(api.create).toHaveBeenCalledOnce();
    expect(requiredItem(api.create.mock.calls, 0)[0]).toMatchObject({
        date: expected,
        mealType: 'DINNER',
        items: [{ productId: PRODUCT_ID, amount: PRODUCT_AMOUNT }],
    });
    expect(requiredItem(api.queryOverview.mock.calls, 0)[2]).toMatchObject({
        dateFrom: new Date(`${day}T00:00:00`).toISOString(),
        dateTo: new Date('2026-04-17T00:00:00').toISOString(),
        dateToExclusive: true,
        mealTypes: 'DINNER',
    });
    expect(api.update).not.toHaveBeenCalled();
});

describe('Returning to the meal diary after saving a meal', () => {
    it('keeps the active diary retry and shows the committed meal without saving again', async () => {
        const api = setupEditorRoutes();
        const saving = new Subject<Meal>();
        const retryingOverview = new Subject<MealOverview>();
        const note = 'Updated dinner in the diary';
        const saved = savedMeal(note);
        api.update.mockReturnValueOnce(saving);
        api.queryOverview.mockReturnValueOnce(throwError(() => new Error('Diary unavailable'))).mockReturnValueOnce(retryingOverview);
        const harness = await RouterTestingHarness.create(MEAL_URL);
        const editor = requireEditor(harness, 'fd-meal-edit');
        changeComment(commentInput(editor), note);
        harness.detectChanges();
        nativeEditorButton(editor, 'MEAL_MANAGE.SAVE_BUTTON').click();
        await vi.waitFor(() => {
            expect(api.update).toHaveBeenCalledExactlyOnceWith(MEAL_ID, expect.objectContaining({ comment: note }), SAVED_REVISION);
        });
        expect(TestBed.inject(Router).url).toBe(MEAL_URL);
        expect(api.queryOverview).not.toHaveBeenCalled();

        saving.next(saved);
        saving.complete();
        await waitForDiaryAsync(harness);
        const diary = requireEditor(harness, 'fd-meal-list');
        expect(diary.querySelector('[role="alert"]')?.textContent).toContain('ERRORS.LOAD_FAILED_TITLE');
        const retry = nativeEditorButton(diary, 'ERRORS.RETRY');
        retry.click();
        retry.click();
        harness.detectChanges();

        expect(api.queryOverview).toHaveBeenCalledTimes(2);
        expect(retryingOverview.observed).toBe(true);
        expect(diary.querySelector('fd-meal-list-day [aria-busy="true"] fd-page-skeleton[role="status"]')).toBeInstanceOf(HTMLElement);
        expect(diary.querySelector('fd-error-state')).toBeNull();

        retryingOverview.next({ ...DIARY, allMeals: { ...DIARY.allMeals, data: [saved], totalItems: 1 } });
        retryingOverview.complete();
        await vi.waitFor(() => {
            harness.detectChanges();
            const card = harness.fixture.debugElement.query(By.directive(MealCardComponent));
            expect(card.injector.get(MealCardComponent).meal()).toMatchObject({ id: MEAL_ID, comment: note });
            expect(diary.querySelector('fd-meal-card')?.textContent).toContain('Green apple');
        });
        expect(api.update).toHaveBeenCalledTimes(1);
        expect(api.create).not.toHaveBeenCalled();
    });
});

describe('Production meal edit route fallback', () => {
    it.each(['blank', 'missing', 'failed'] as const)('returns to the diary for a %s meal', async reason => {
        const api = setupEditorRoutes();
        api.getById.mockReturnValueOnce(reason === 'failed' ? throwError(() => new Error('Unavailable')) : of(null));
        const harness = await RouterTestingHarness.create(`/meals/${reason === 'blank' ? '%20' : MEAL_ID}/edit`);

        await waitForDiaryAsync(harness);
        expect(harness.routeNativeElement?.querySelector('fd-meal-edit')).toBeNull();
        expect(api.getById.mock.calls).toEqual(reason === 'blank' ? [] : [[MEAL_ID]]);
        expect(api.update).not.toHaveBeenCalled();
    });

    it('opens the privacy destination before reading the edit meal when health consent is denied', async () => {
        const api = setupEditorRoutes({ consentGranted: false });
        const harness = await RouterTestingHarness.create(MEAL_URL);
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(TestBed.inject(Router).url).toBe(PRIVACY_URL);
            expect(harness.routeNativeElement?.textContent).toContain('Privacy preferences');
        });
        expect(api.getById).not.toHaveBeenCalled();
        expect(api.update).not.toHaveBeenCalled();
    });
});

describe('Production saved meal quantity and update recovery', () => {
    it('blocks an excessive quantity, preserves the corrected draft after a failed write and retries the original meal', async () => {
        const api = setupEditorRoutes();
        const writing = new Subject<Meal>();
        api.update.mockReturnValueOnce(writing).mockReturnValueOnce(of(savedMeal(ORIGINAL_NOTE, CORRECTED_AMOUNT)));
        const harness = await RouterTestingHarness.create(MEAL_URL);
        const editor = requireEditor(harness, 'fd-meal-edit');
        const item = openMealQuantityEditor(harness, editor);
        const amount = mealQuantityInput(item);
        const applyAmount = nativeEditorButton(item, 'MEAL_MANAGE.MANUAL_ITEM_DIALOG_EDIT_SAVE');
        expect(amount.valueAsNumber).toBe(PRODUCT_AMOUNT);

        enterMealQuantity(amount, MAXIMUM_CONSUMED_QUANTITY + 1);
        harness.detectChanges();
        expect(item.textContent).toContain('MEAL_MANAGE.MAX_AMOUNT_ERROR');
        expect(amount.getAttribute('aria-invalid')).toBe('true');
        expect(applyAmount.disabled).toBe(true);
        applyAmount.click();
        expect(item.isConnected).toBe(true);
        expect(api.update).not.toHaveBeenCalled();

        enterMealQuantity(amount, CORRECTED_AMOUNT);
        harness.detectChanges();
        expect(applyAmount.disabled).toBe(false);
        applyAmount.click();
        await vi.waitFor(() => {
            expect(item.isConnected).toBe(false);
        });
        harness.detectChanges();

        const save = nativeEditorButton(editor, 'MEAL_MANAGE.SAVE_BUTTON');
        save.click();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(api.update).toHaveBeenCalledExactlyOnceWith(
                MEAL_ID,
                expect.objectContaining({ items: [expect.objectContaining({ productId: PRODUCT_ID, amount: CORRECTED_AMOUNT })] }),
                SAVED_REVISION,
            );
            expect(save.disabled).toBe(true);
        });
        await expect(TestBed.inject(Router).navigateByUrl(OTHER_URL)).resolves.toBe(false);
        expect(document.querySelector('fd-confirm-delete-dialog')).toBeNull();

        writing.error(new HttpErrorResponse({ status: 0 }));
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(editor.querySelector('.meal-manage__footer-error')?.textContent).toContain('FORM_ERRORS.SAVE_CONNECTION');
            expect(save.disabled).toBe(false);
        });
        const retained = openMealQuantityEditor(harness, editor);
        expect(mealQuantityInput(retained).valueAsNumber).toBe(CORRECTED_AMOUNT);
        nativeEditorButton(retained, 'PRODUCT_MANAGE.CANCEL_BUTTON').click();
        await vi.waitFor(() => {
            expect(retained.isConnected).toBe(false);
        });
        harness.detectChanges();

        save.click();
        await waitForDiaryAsync(harness);
        expect(api.update).toHaveBeenCalledTimes(2);
        expect(api.update.mock.calls[1]).toEqual(api.update.mock.calls[0]);
        expect(api.create).not.toHaveBeenCalled();
    });
});

describe('Meal quantity dialog route ownership', () => {
    it.each(['clean', 'edited'] as const)('closes an unapplied quantity when leaving the %s meal form', async draft => {
        const api = setupEditorRoutes();
        const harness = await RouterTestingHarness.create(MEAL_URL);
        const editor = requireEditor(harness, 'fd-meal-edit');
        const router = TestBed.inject(Router);
        if (draft === 'edited') {
            changeComment(commentInput(editor), 'A note that has not been saved');
            harness.detectChanges();
        }
        const itemDialog = openMealQuantityEditor(harness, editor);
        const amount = mealQuantityInput(itemDialog);
        expect(amount.valueAsNumber).toBe(PRODUCT_AMOUNT);
        enterMealQuantity(amount, CORRECTED_AMOUNT);
        harness.detectChanges();
        expect(amount.valueAsNumber).toBe(CORRECTED_AMOUNT);

        if (draft === 'edited') {
            const stay = router.navigateByUrl(OTHER_URL);
            await chooseDepartureAsync(harness, 'UNSAVED_CHANGES.STAY');
            await expect(stay).resolves.toBe(false);
            expect(itemDialog.isConnected).toBe(true);
            expect(amount.valueAsNumber).toBe(CORRECTED_AMOUNT);
        }
        const departure = router.navigateByUrl(OTHER_URL);
        if (draft === 'edited') {
            await chooseDepartureAsync(harness, 'UNSAVED_CHANGES.DISCARD');
        }
        await expect(departure).resolves.toBe(true);
        expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toBe('Home');
        expect(itemDialog.isConnected).toBe(false);
        expect(api.update).not.toHaveBeenCalled();

        await harness.navigateByUrl(MEAL_URL);
        const reopened = openMealQuantityEditor(harness, requireEditor(harness, 'fd-meal-edit'));
        expect(mealQuantityInput(reopened).valueAsNumber).toBe(PRODUCT_AMOUNT);
    });
});

describe('Meal quantity ownership when the edit route is reused', () => {
    it('dismisses the original quantity draft and saves only the new meal', async () => {
        const api = setupEditorRoutes();
        const nextMealId = entityId<'meal'>('next-meal');
        const nextProductId = entityId<'product'>('banana');
        const nextAmount = 80;
        const nextNote = 'Another saved meal';
        const nextProduct = { ...createEmptyProductSnapshot(), id: nextProductId, name: 'Banana' };
        const nextSnapshot = savedMeal(nextNote, nextAmount, nextProduct);
        const nextMeal: Meal = {
            ...nextSnapshot,
            revision: 'second-meal-revision',
            id: nextMealId,
            items: nextSnapshot.items.map(item => ({ ...item, id: entityId<'meal-item'>('banana-portion'), mealId: nextMealId })),
        };
        api.getById.mockReturnValueOnce(of(savedMeal())).mockReturnValueOnce(of(nextMeal));
        api.update.mockReturnValueOnce(
            of({
                ...nextMeal,
                items: nextMeal.items.map(item =>
                    item.sourceType === MealSourceType.Product ? { ...item, amount: productQuantityFromStored(CORRECTED_AMOUNT) } : item,
                ),
            }),
        );
        const harness = await RouterTestingHarness.create(MEAL_URL);
        const originalEditor = requireEditor(harness, 'fd-meal-edit');
        const originalDialog = openMealQuantityEditor(harness, originalEditor);
        expect(originalDialog.textContent).toContain('Green apple');
        enterMealQuantity(mealQuantityInput(originalDialog), CORRECTED_AMOUNT);
        harness.detectChanges();

        await harness.navigateByUrl(`/meals/${nextMealId}/edit`);
        harness.detectChanges();
        const nextEditor = requireEditor(harness, 'fd-meal-edit');
        expect(nextEditor).toBe(originalEditor);
        expect(commentInput(nextEditor).value).toBe(nextNote);
        expect(originalDialog.isConnected).toBe(false);
        expect(api.update).not.toHaveBeenCalled();

        const nextDialog = openMealQuantityEditor(harness, nextEditor);
        expect(nextDialog.textContent).toContain('Banana');
        const quantity = mealQuantityInput(nextDialog);
        expect(quantity.valueAsNumber).toBe(nextAmount);
        enterMealQuantity(quantity, CORRECTED_AMOUNT);
        harness.detectChanges();
        nativeEditorButton(nextDialog, 'MEAL_MANAGE.MANUAL_ITEM_DIALOG_EDIT_SAVE').click();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(nextDialog.isConnected).toBe(false);
        });
        nativeEditorButton(nextEditor, 'MEAL_MANAGE.SAVE_BUTTON').click();
        await waitForDiaryAsync(harness);
        expect(api.getById.mock.calls).toEqual([[MEAL_ID], [nextMealId]]);
        expect(api.update).toHaveBeenCalledExactlyOnceWith(
            nextMealId,
            expect.objectContaining({
                comment: nextNote,
                items: [
                    {
                        productId: nextProductId,
                        recipeId: null,
                        expectedProductRevision: 0,
                        expectedProductUnit: 'G',
                        amount: CORRECTED_AMOUNT,
                        origin: 'Manual',
                    },
                ],
            }),
            'second-meal-revision',
        );
    });
});

describe('Meal recognition review route ownership', () => {
    it('starts another meal with its recognition items collapsed even when the editor is reused', async () => {
        const api = setupEditorRoutes({ premium: true });
        const nextMealId = entityId<'meal'>('next-dinner');
        api.getById
            .mockReturnValueOnce(of(mealWithRecognition(MEAL_ID, ORIGINAL_NOTE, 'Broccoli', 'Carrots', 'Spinach')))
            .mockReturnValueOnce(of(mealWithRecognition(nextMealId, 'Next dinner', 'Cauliflower', 'Peas', 'Cabbage')));
        const harness = await RouterTestingHarness.create(MEAL_URL);
        const originalPreview = requireEditor(harness, 'fd-meal-ai-sessions');

        expect(originalPreview.textContent).toContain('Broccoli');
        expect(originalPreview.textContent).not.toContain('Spinach');
        expect(recognitionPreviewToggle(originalPreview).getAttribute('aria-expanded')).toBe('false');
        recognitionPreviewToggle(originalPreview).click();
        harness.detectChanges();
        expect(originalPreview.textContent).toContain('Spinach');
        expect(recognitionPreviewToggle(originalPreview).getAttribute('aria-expanded')).toBe('true');

        await harness.navigateByUrl(`/meals/${nextMealId}/edit`);
        const nextPreview = requireEditor(harness, 'fd-meal-ai-sessions');
        expect(nextPreview).toBe(originalPreview);
        expect(nextPreview.textContent).toContain('Cauliflower');
        expect(nextPreview.textContent).toContain('Peas');
        expect(nextPreview.textContent).not.toContain('Spinach');
        expect(nextPreview.textContent).not.toContain('Cabbage');
        expect(recognitionPreviewToggle(nextPreview).getAttribute('aria-expanded')).toBe('false');

        recognitionPreviewToggle(nextPreview).click();
        harness.detectChanges();
        expect(nextPreview.textContent).toContain('Cabbage');
        expect(recognitionPreviewToggle(nextPreview).getAttribute('aria-expanded')).toBe('true');
        expect(api.update).not.toHaveBeenCalled();
    });

    it('closes an open recognition review when leaving the meal and keeps the saved items unchanged', async () => {
        const api = setupEditorRoutes({ premium: true });
        api.getById.mockReturnValue(of(mealWithRecognition(MEAL_ID, ORIGINAL_NOTE, 'Broccoli')));
        const harness = await RouterTestingHarness.create(MEAL_URL);
        const editor = requireEditor(harness, 'fd-meal-edit');
        nativeEditorButton(editor, 'MEAL_MANAGE.ITEMS_AI_EDIT').click();
        await vi.dynamicImportSettled();
        const review = await waitForRecognitionReviewAsync(harness, 'Broccoli');

        await harness.navigateByUrl(OTHER_URL);
        expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toBe('Home');
        expect(review.isConnected).toBe(false);
        expect(api.update).not.toHaveBeenCalled();

        await harness.navigateByUrl(MEAL_URL);
        expect(requireEditor(harness, 'fd-meal-edit').querySelector('fd-meal-ai-sessions')?.textContent).toContain('Broccoli');
    });

    it('dismisses the original recognition review when the editor opens another meal on the same route', async () => {
        const api = setupEditorRoutes({ premium: true });
        const nextMealId = entityId<'meal'>('next-dinner');
        const nextNote = 'Next dinner';
        api.getById
            .mockReturnValueOnce(of(mealWithRecognition(MEAL_ID, ORIGINAL_NOTE, 'Broccoli')))
            .mockReturnValueOnce(of(mealWithRecognition(nextMealId, nextNote, 'Cauliflower')));
        const harness = await RouterTestingHarness.create(MEAL_URL);
        const originalEditor = requireEditor(harness, 'fd-meal-manage-form');
        nativeEditorButton(originalEditor, 'MEAL_MANAGE.ITEMS_AI_EDIT').click();
        const originalReview = await waitForRecognitionReviewAsync(harness, 'Broccoli');

        await harness.navigateByUrl(`/meals/${nextMealId}/edit`);
        harness.detectChanges();
        const nextEditor = requireEditor(harness, 'fd-meal-manage-form');
        expect(nextEditor).toBe(originalEditor);
        expect(commentInput(nextEditor).value).toBe(nextNote);
        expect(originalReview.isConnected).toBe(false);

        nativeEditorButton(nextEditor, 'MEAL_MANAGE.ITEMS_AI_EDIT').click();
        const nextReview = await waitForRecognitionReviewAsync(harness, 'Cauliflower');
        nativeEditorButton(nextReview, 'COMMON.CANCEL').click();
        await vi.waitFor(() => {
            expect(nextReview.isConnected).toBe(false);
        });
        expect(api.getById.mock.calls).toEqual([[MEAL_ID], [nextMealId]]);
        expect(api.update).not.toHaveBeenCalled();
    });
});

describe('Meal editor photo upload route ownership', () => {
    it('does not carry an in-flight photo upload into another meal', async () => {
        const { originalUpload, nextUpload, upload, api, nextMeal, originalPhoto, nextPhoto, firstWrite, revokeUrl } =
            setupMealPhotoUploadRoute();

        const harness = await RouterTestingHarness.create(MEAL_URL);
        const editor = requireEditor(harness, 'fd-meal-manage-form');
        const originalUploader = requireEditor(harness, MEAL_PHOTO_FIELD_SELECTOR);
        const originalDisclosure = editor.querySelector(MEAL_EXTRAS_SELECTOR);
        const originalFile = new File(['original photo'], 'original.png', { type: 'image/png' });
        chooseMealEditorPhoto(editor, originalFile);
        await vi.waitFor(() => {
            expect(upload).toHaveBeenCalledExactlyOnceWith(originalFile);
            expect(originalUpload.observed).toBe(true);
        });
        harness.detectChanges();
        expect(nativeEditorButton(editor, 'MEAL_MANAGE.SAVE_BUTTON').disabled).toBe(true);

        await harness.navigateByUrl(`${MEAL_URL}?mealType=BREAKFAST`);
        expect(requireEditor(harness, MEAL_PHOTO_FIELD_SELECTOR)).toBe(originalUploader);
        expect(originalUpload.observed).toBe(true);
        expect(revokeUrl).not.toHaveBeenCalled();

        await harness.navigateByUrl(`/meals/${nextMeal.id}/edit`);
        expect(requireEditor(harness, 'fd-meal-manage-form')).toBe(editor);
        const nextUploader = requireEditor(harness, MEAL_PHOTO_FIELD_SELECTOR);
        expect(originalUploader.isConnected).toBe(false);
        expect(originalUpload.observed).toBe(false);
        expect(revokeUrl).toHaveBeenCalledExactlyOnceWith('blob:meal-photo-draft');
        const nextDisclosure = editor.querySelector<HTMLDetailsElement>(MEAL_EXTRAS_SELECTOR);
        expect(nextDisclosure).toBe(originalDisclosure);
        expect(nextDisclosure?.open).toBe(true);
        expect(nextUploader.querySelector<HTMLInputElement>('input[type="file"]')?.disabled).toBe(false);
        expect(nativeEditorButton(editor, 'MEAL_MANAGE.SAVE_BUTTON').disabled).toBe(false);
        expect(commentInput(editor).value).toBe(nextMeal.comment);
        expect(api.getById.mock.calls).toEqual([[MEAL_ID], [nextMeal.id]]);
        originalUpload.next(originalPhoto);
        originalUpload.complete();
        harness.detectChanges();

        const preview = nextUploader.querySelector('img.image-upload-field__preview')?.getAttribute('src') ?? null;
        const save = nativeEditorButton(editor, 'MEAL_MANAGE.SAVE_BUTTON');
        expect(save.disabled).toBe(false);
        save.click();
        await vi.waitFor(() => {
            expect(api.update).toHaveBeenCalledOnce();
        });
        const [savedId, firstPayload, firstRevision] = requiredItem(api.update.mock.calls, 0);
        expect(firstRevision).toBe('next-photo-revision');
        expect({ savedId, preview, imageAssetId: firstPayload.imageAssetId, imageUrl: firstPayload.imageUrl }).toEqual({
            savedId: nextMeal.id,
            preview: null,
            imageAssetId: null,
            imageUrl: null,
        });

        firstWrite.error(new HttpErrorResponse({ status: 503, statusText: 'Fixture save unavailable' }));
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(save.disabled).toBe(false);
        });
        const nextFile = new File(['next photo'], 'next.png', { type: 'image/png' });
        chooseMealEditorPhoto(editor, nextFile);
        await vi.waitFor(() => {
            expect(upload).toHaveBeenNthCalledWith(2, nextFile);
            expect(nextUpload.observed).toBe(true);
        });
        nextUpload.next(nextPhoto);
        nextUpload.complete();
        harness.detectChanges();
        expect(nextUploader.querySelector('img.image-upload-field__preview')?.getAttribute('src')).toBe(nextPhoto.url);
        save.click();
        await waitForDiaryAsync(harness);
        expect(api.update).toHaveBeenNthCalledWith(
            2,
            nextMeal.id,
            expect.objectContaining({ imageAssetId: nextPhoto.assetId, imageUrl: nextPhoto.url }),
            'next-photo-revision',
        );
        expect(nextUploader.isConnected).toBe(false);

        await verifyReopenedPhotoAsync(harness, { api, nextMeal, nextPhoto });
    });
});

async function verifyReopenedPhotoAsync(
    harness: RouterTestingHarness,
    { api, nextMeal, nextPhoto }: Pick<MealPhotoUploadRoute, 'api' | 'nextMeal' | 'nextPhoto'>,
): Promise<void> {
    api.getById.mockReturnValueOnce(of({ ...nextMeal, imageUrl: nextPhoto.url, imageAssetId: nextPhoto.assetId }));
    await harness.navigateByUrl(`/meals/${nextMeal.id}/edit`);
    const reopenedUploader = requireEditor(harness, MEAL_PHOTO_FIELD_SELECTOR);
    expect(reopenedUploader.querySelector('img.image-upload-field__preview')?.getAttribute('src')).toBe(nextPhoto.url);
    expect(api.update).toHaveBeenCalledTimes(2);
}

type MealPhotoUploadRoute = {
    originalUpload: Subject<ImageSelection>;
    nextUpload: Subject<ImageSelection>;
    upload: Mock<ImageUploadFacade['upload']>;
    api: MealEditorApi;
    nextMeal: Meal;
    originalPhoto: ImageSelection;
    nextPhoto: ImageSelection;
    firstWrite: Subject<Meal>;
    revokeUrl: MockInstance<typeof URL.revokeObjectURL>;
};

function setupMealPhotoUploadRoute(): MealPhotoUploadRoute {
    const originalUpload = new Subject<ImageSelection>();
    const nextUpload = new Subject<ImageSelection>();
    const upload = vi.fn<ImageUploadFacade['upload']>().mockReturnValueOnce(originalUpload).mockReturnValueOnce(nextUpload);
    TestBed.configureTestingModule({ providers: [{ provide: ImageUploadFacade, useValue: { upload } }] });
    const api = setupEditorRoutes();
    const nextMeal: Meal = { ...savedMeal('Next dinner'), id: entityId<'meal'>('next-dinner'), revision: 'next-photo-revision' };
    api.getById.mockReturnValueOnce(of(savedMeal())).mockReturnValueOnce(of(nextMeal));
    const originalPhoto = imageSelection('https://images.example.test/original-meal.jpg', 'original-meal-photo');
    const nextPhoto = imageSelection('https://images.example.test/next-meal.jpg', 'next-meal-photo');
    const firstWrite = new Subject<Meal>();
    api.update
        .mockReturnValueOnce(firstWrite)
        .mockReturnValueOnce(of({ ...nextMeal, imageUrl: nextPhoto.url, imageAssetId: nextPhoto.assetId }));
    const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:meal-photo-draft');
    const revokeUrl = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    onTestFinished(() => {
        createUrl.mockRestore();
        revokeUrl.mockRestore();
    });
    return { originalUpload, nextUpload, upload, api, nextMeal, originalPhoto, nextPhoto, firstWrite, revokeUrl };
}

function chooseMealEditorPhoto(editor: HTMLElement, file: File): void {
    const details = editor.querySelector<HTMLDetailsElement>(MEAL_EXTRAS_SELECTOR);
    const summary = details?.querySelector('summary');
    const input = details?.querySelector<HTMLInputElement>('fd-image-upload-field input[type="file"]');
    if (details === null || summary === null || summary === undefined || input === null || input === undefined) {
        throw new Error('Expected the rendered optional meal photo chooser');
    }
    if (!details.open) {
        summary.click();
    }
    expect(details.open).toBe(true);
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('Saving an edited meal photo review', () => {
    it('prevents saving an empty recognition and still saves a corrected amount after reopening', async () => {
        const api = setupEditorRoutes({ premium: true });
        const saved = { ...mealWithRecognition(MEAL_ID, ORIGINAL_NOTE, 'Broccoli'), items: [] };
        api.getById.mockReturnValue(of(saved));
        api.update.mockReturnValueOnce(of(saved));
        const harness = await RouterTestingHarness.create(MEAL_URL);
        const editor = requireEditor(harness, 'fd-meal-edit');
        const edit = nativeEditorButton(editor, 'MEAL_MANAGE.ITEMS_AI_EDIT');
        edit.click();
        const review = await waitForRecognitionReviewAsync(harness, 'Broccoli');

        nativeEditorButton(review, 'MEAL_MANAGE.PHOTO_AI_DIALOG.EDIT_BUTTON').click();
        harness.detectChanges();
        nativeEditorButton(review, 'COMMON.DELETE').click();
        harness.detectChanges();
        nativeEditorButton(review, 'MEAL_MANAGE.PHOTO_AI_DIALOG.SAVE').click();
        harness.detectChanges();

        const save = nativeEditorButton(review, 'MEAL_MANAGE.PHOTO_AI_DIALOG.SAVE');
        save.click();
        harness.detectChanges();
        expect({ disabled: save.disabled, open: review.isConnected }).toEqual({ disabled: true, open: true });
        expect(api.update).not.toHaveBeenCalled();
        nativeEditorButton(review, 'COMMON.CANCEL').click();
        await vi.waitFor(() => {
            expect(review.isConnected).toBe(false);
        });
        expect(editor.querySelector('fd-meal-ai-sessions')?.textContent).toContain('Broccoli');

        edit.click();
        const reopened = await waitForRecognitionReviewAsync(harness, 'Broccoli');
        nativeEditorButton(reopened, 'MEAL_MANAGE.PHOTO_AI_DIALOG.EDIT_BUTTON').click();
        harness.detectChanges();
        const amount = reopened.querySelector<HTMLInputElement>('.photo-ai-dialog__edit-input--amount');
        if (amount === null) {
            throw new Error('Expected the photo recognition quantity input');
        }
        enterMealQuantity(amount, CORRECTED_AMOUNT);
        nativeEditorButton(reopened, 'MEAL_MANAGE.PHOTO_AI_DIALOG.SAVE').click();
        harness.detectChanges();
        nativeEditorButton(reopened, 'MEAL_MANAGE.PHOTO_AI_DIALOG.SAVE').click();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(reopened.isConnected).toBe(false);
            expect(editor.querySelector('.meal-manage__ai-summary-amount')?.textContent).toContain(String(CORRECTED_AMOUNT));
        });
        nativeEditorButton(editor, 'MEAL_MANAGE.SAVE_BUTTON').click();
        await waitForDiaryAsync(harness);

        expect(api.update).toHaveBeenCalledExactlyOnceWith(
            MEAL_ID,
            expect.objectContaining({
                items: [],
                aiSessions: [
                    expect.objectContaining({ items: [expect.objectContaining({ nameEn: 'Broccoli', amount: CORRECTED_AMOUNT })] }),
                ],
            }),
            SAVED_REVISION,
        );
    });
});

describe('Recognition row removal on the meal edit route', () => {
    it('does not remove the next recognition when the same visible delete button receives a second click', async () => {
        const api = setupEditorRoutes({ premium: true });
        const firstSession = recognitionSession(MEAL_ID, 'broccoli-recognition', ['Broccoli']);
        const nextSession = recognitionSession(MEAL_ID, 'cauliflower-recognition', ['Cauliflower']);
        const remaining = { ...savedMeal(), revision: REOPENED_REVISION, aiSessions: [nextSession] };
        api.getById
            .mockReturnValueOnce(of({ ...remaining, revision: SAVED_REVISION, aiSessions: [firstSession, nextSession] }))
            .mockReturnValueOnce(of(remaining));
        api.update.mockReturnValueOnce(of(remaining)).mockReturnValueOnce(of({ ...remaining, aiSessions: [] }));
        const harness = await RouterTestingHarness.create(MEAL_URL);
        const preview = requireEditor(harness, 'fd-meal-ai-sessions');
        const firstRow = recognitionRow(preview, 'Broccoli');
        const remove = nativeEditorButton(firstRow, 'MEAL_MANAGE.ITEMS_AI_DELETE');

        remove.click();
        expect(remove.isConnected).toBe(true);
        expect(firstRow.textContent).toContain('Broccoli');
        remove.click();
        harness.detectChanges();

        const editor = requireEditor(harness, 'fd-meal-manage-form');
        const remainingPreviewText = editor.querySelector('fd-meal-ai-sessions')?.textContent ?? '';
        expect(remainingPreviewText).toContain('Cauliflower');
        expect(remainingPreviewText).not.toContain('Broccoli');
        nativeEditorButton(editor, 'MEAL_MANAGE.SAVE_BUTTON').click();
        const router = TestBed.inject(Router);
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(router.url.split('?')[0]).toBe(MEALS_URL);
        });
        expect(api.update).toHaveBeenCalledExactlyOnceWith(
            MEAL_ID,
            expect.objectContaining({
                aiSessions: [expect.objectContaining({ items: [expect.objectContaining({ nameEn: 'Cauliflower' })] })],
            }),
            SAVED_REVISION,
        );

        await harness.navigateByUrl(MEAL_URL);
        const freshPreview = requireEditor(harness, 'fd-meal-ai-sessions');
        nativeEditorButton(recognitionRow(freshPreview, 'Cauliflower'), 'MEAL_MANAGE.ITEMS_AI_DELETE').click();
        harness.detectChanges();
        const freshEditor = requireEditor(harness, 'fd-meal-manage-form');
        expect(freshEditor.querySelectorAll('fd-meal-ai-sessions .meal-manage__ai-summary')).toHaveLength(0);
        expect(freshEditor.textContent).not.toContain('Cauliflower');
        nativeEditorButton(freshEditor, 'MEAL_MANAGE.SAVE_BUTTON').click();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(api.update).toHaveBeenNthCalledWith(2, MEAL_ID, expect.objectContaining({ aiSessions: [] }), REOPENED_REVISION);
        });
    });
});

it('does not open a neighboring recognition from a removed row edit button', async () => {
    const api = setupEditorRoutes({ premium: true });
    const broccoli = recognitionSession(MEAL_ID, 'broccoli-recognition', ['Broccoli']);
    const cauliflower = recognitionSession(MEAL_ID, 'cauliflower-recognition', ['Cauliflower']);
    api.getById.mockReturnValueOnce(of({ ...savedMeal(), aiSessions: [broccoli, cauliflower] }));
    const harness = await RouterTestingHarness.create(MEAL_URL);
    const preview = requireEditor(harness, 'fd-meal-ai-sessions');
    const firstRow = recognitionRow(preview, 'Broccoli');
    const edit = nativeEditorButton(firstRow, 'MEAL_MANAGE.ITEMS_AI_EDIT');
    expect(edit.disabled).toBe(false);

    nativeEditorButton(firstRow, 'MEAL_MANAGE.ITEMS_AI_DELETE').click();
    expect(edit.isConnected).toBe(true);
    expect(firstRow.textContent).toContain('Broccoli');
    edit.click();
    await vi.dynamicImportSettled();
    await harness.fixture.whenStable();
    harness.detectChanges();

    expect(document.querySelector('fd-meal-photo-recognition-dialog')?.textContent ?? null).toBeNull();
    const nextPreview = requireEditor(harness, 'fd-meal-ai-sessions');
    expect(nextPreview.textContent).not.toContain('Broccoli');
    nativeEditorButton(recognitionRow(nextPreview, 'Cauliflower'), 'MEAL_MANAGE.ITEMS_AI_EDIT').click();
    const review = await waitForRecognitionReviewAsync(harness, 'Cauliflower');
    nativeEditorButton(review, 'COMMON.CANCEL').click();
    await vi.waitFor(() => {
        harness.detectChanges();
        expect(document.querySelector('fd-meal-photo-recognition-dialog')).toBeNull();
    });
    expect(api.update).not.toHaveBeenCalled();
});

describe('Manual row removal on the meal edit route', () => {
    it('keeps the later manual items in order after a second click on the same visible remove button', async () => {
        const api = setupEditorRoutes();
        const original = savedMeal();
        const bananaAmount = 60;
        const carrotAmount = 25;
        const banana = savedProductItem('banana', 'Banana', bananaAmount);
        const carrot = savedProductItem('carrot', 'Carrot', carrotAmount);
        const remaining = { ...original, revision: REOPENED_REVISION, items: [banana, carrot] };
        api.getById.mockReturnValueOnce(of({ ...original, items: [...original.items, banana, carrot] })).mockReturnValueOnce(of(remaining));
        api.update.mockReturnValueOnce(of(remaining)).mockReturnValueOnce(of({ ...remaining, items: [carrot] }));
        const router = TestBed.inject(Router);
        const harness = await RouterTestingHarness.create(MEAL_URL);
        const editor = requireEditor(harness, 'fd-meal-manage-form');
        const firstRow = manualItemRow(editor, 'Green apple');
        const remove = nativeEditorButton(firstRow, 'MEAL_MANAGE.REMOVE_ITEM');

        remove.click();
        expect(remove.isConnected).toBe(true);
        expect(firstRow.textContent).toContain('Green apple');
        remove.click();
        harness.detectChanges();

        expect(manualItemNames(editor)).toEqual(['Banana', 'Carrot']);
        nativeEditorButton(editor, 'MEAL_MANAGE.SAVE_BUTTON').click();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(router.url.split('?')[0]).toBe(MEALS_URL);
        });
        expect(api.update).toHaveBeenCalledExactlyOnceWith(
            MEAL_ID,
            expect.objectContaining({
                items: [
                    {
                        productId: banana.product.id,
                        recipeId: null,
                        expectedProductRevision: 0,
                        expectedProductUnit: 'G',
                        amount: banana.amount,
                        origin: 'Manual',
                    },
                    {
                        productId: carrot.product.id,
                        recipeId: null,
                        expectedProductRevision: 0,
                        expectedProductUnit: 'G',
                        amount: carrot.amount,
                        origin: 'Manual',
                    },
                ],
            }),
            SAVED_REVISION,
        );

        await harness.navigateByUrl(MEAL_URL);
        const freshEditor = requireEditor(harness, 'fd-meal-manage-form');
        nativeEditorButton(manualItemRow(freshEditor, 'Banana'), 'MEAL_MANAGE.REMOVE_ITEM').click();
        harness.detectChanges();
        expect(manualItemNames(freshEditor)).toEqual(['Carrot']);
        nativeEditorButton(freshEditor, 'MEAL_MANAGE.SAVE_BUTTON').click();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(api.update).toHaveBeenNthCalledWith(
                2,
                MEAL_ID,
                expect.objectContaining({
                    items: [
                        {
                            productId: carrot.product.id,
                            recipeId: null,
                            expectedProductRevision: 0,
                            expectedProductUnit: 'G',
                            amount: carrot.amount,
                            origin: 'Manual',
                        },
                    ],
                }),
                REOPENED_REVISION,
            );
        });
    });
});

function savedProductItem(productId: string, name: string, amount: number): ProductMealItem & { product: Product } {
    return {
        id: entityId<'meal-item'>(`${productId}-portion`),
        mealId: MEAL_ID,
        amount: productQuantityFromStored(amount),
        sourceType: MealSourceType.Product,
        product: { ...createEmptyProductSnapshot(), id: entityId<'product'>(productId), name },
        recipe: null,
    };
}

function manualItemRow(editor: HTMLElement, name: string): HTMLElement {
    const rows = [...editor.querySelectorAll<HTMLElement>('.meal-manage__manual-summary')];
    const row = rows.find(candidate => candidate.querySelector('.meal-manage__ai-summary-name')?.textContent.trim() === name);
    if (row === undefined) {
        throw new Error(`Expected the visible manual row for ${name}`);
    }
    return row;
}

function manualItemNames(editor: HTMLElement): string[] {
    return [...editor.querySelectorAll('.meal-manage__manual-summary .meal-manage__ai-summary-name')].map(node => node.textContent.trim());
}

function recognitionRow(preview: HTMLElement, food: string): HTMLElement {
    const rows = [...preview.querySelectorAll<HTMLElement>('.meal-manage__ai-summary')];
    const row = rows.find(item => item.textContent.includes(food));
    if (row === undefined) {
        throw new Error(`Expected the visible recognition row for ${food}`);
    }
    return row;
}

function recognitionPreviewToggle(preview: HTMLElement): HTMLButtonElement {
    const button = preview.querySelector('.meal-manage__ai-summary-more button');
    if (!(button instanceof HTMLButtonElement)) {
        throw new Error('Expected a recognition preview expansion button');
    }
    return button;
}

function mealWithRecognition(mealId: Meal['id'], comment: string, food: string, ...additionalItems: string[]): Meal {
    const meal = savedMeal(comment);
    const sessionId = `${mealId}-recognition`;
    return {
        ...meal,
        id: mealId,
        items: meal.items.map(item => ({ ...item, id: entityId<'meal-item'>(`${mealId}-portion`), mealId })),
        aiSessions: [recognitionSession(mealId, sessionId, [food, ...additionalItems])],
    };
}

function recognitionSession(mealId: Meal['id'], sessionId: string, foods: readonly string[]): MealAiSession {
    return {
        id: sessionId,
        mealId,
        imageUrl: `/images/${mealId}.jpg`,
        recognizedAtUtc: '2026-05-04T15:00:00Z',
        items: foods.map((nameEn, index) => ({
            id: `${sessionId}-item-${index}`,
            sessionId,
            nameEn,
            amount: 100,
            unit: 'g',
            calories: 34,
            proteins: 3,
            fats: 0,
            carbs: 7,
            fiber: 3,
            alcohol: 0,
        })),
    };
}

async function waitForRecognitionReviewAsync(harness: RouterTestingHarness, food: string): Promise<Element> {
    return vi.waitFor(() => {
        harness.detectChanges();
        const dialog = document.querySelector('fd-meal-photo-recognition-dialog');
        if (dialog === null) {
            throw new Error('Expected the native meal recognition review');
        }
        expect(dialog.textContent).toContain(food);
        return dialog;
    });
}

describe('Routed meal item replacement', () => {
    it('returns to the original quantity when cancelling a replacement in the common picker', async () => {
        const api = setupEditorRoutes();
        const harness = await RouterTestingHarness.create(MEAL_URL);
        const editor = requireEditor(harness, 'fd-meal-edit');
        const original = openMealQuantityEditor(harness, editor);
        enterMealQuantity(mealQuantityInput(original), CORRECTED_AMOUNT);
        harness.detectChanges();
        const source = original.querySelector<HTMLButtonElement>('.meal-manual-item-dialog__source-selector');
        if (source === null) {
            throw new Error('Expected an editable product');
        }
        source.click();
        harness.detectChanges();
        expect(original.querySelector('fd-item-select-dialog')).toBeTruthy();
        expect(original.querySelector('input[type="number"]')).toBeNull();
        expect(original.textContent).not.toContain('MEAL_MANAGE.MANUAL_ITEM_DIALOG_EDIT_SAVE');
        expect(original.querySelector<HTMLButtonElement>('fd-ui-button.item-picker__confirm button')?.disabled).toBe(true);
        nativeEditorButton(original, 'COMMON.CANCEL').click();
        harness.detectChanges();
        expect(mealQuantityInput(original).valueAsNumber).toBe(CORRECTED_AMOUNT);
        expect(original.textContent).toContain('Green apple');
        nativeEditorButton(original, 'PRODUCT_MANAGE.CANCEL_BUTTON').click();
        expect(api.update).not.toHaveBeenCalled();
    });
});

describe('Routed meal manual item cancellation', () => {
    it('keeps the saved meal editable after cancelling the empty item picker twice', async () => {
        const api = setupEditorRoutes();
        api.update.mockReturnValueOnce(of(savedMeal(ORIGINAL_NOTE, CORRECTED_AMOUNT)));
        const harness = await RouterTestingHarness.create(MEAL_URL);
        const editor = requireEditor(harness, 'fd-meal-edit');
        nativeEditorButton(editor, 'MEAL_COMPOSITION.ADD').click();
        harness.detectChanges();
        const addItem = nativeEditorButton(editor, 'AI_INPUT_BAR.MANUAL_ACTION');
        expect(addItem.closest('[hidden]')).toBeNull();

        addItem.click();
        await cancelEmptyMealPickerAsync(harness);

        addItem.click();
        await cancelEmptyMealPickerAsync(harness);
        harness.detectChanges();
        const itemNames = Array.from(editor.querySelectorAll('.meal-manage__ai-summary-name'), item => item.textContent.trim());
        expect(itemNames).toEqual(['Green apple']);
        expect(api.update).not.toHaveBeenCalled();

        const original = openMealQuantityEditor(harness, editor);
        const amount = mealQuantityInput(original);
        const apply = nativeEditorButton(original, 'MEAL_MANAGE.MANUAL_ITEM_DIALOG_EDIT_SAVE');
        expect(amount.valueAsNumber).toBe(PRODUCT_AMOUNT);
        amount.focus();
        amount.value = '';
        amount.dispatchEvent(new Event('input', { bubbles: true }));
        amount.blur();
        harness.detectChanges();
        expect(apply.disabled).toBe(true);
        expect(original.textContent).toContain('FORM_ERRORS.REQUIRED');

        enterMealQuantity(amount, CORRECTED_AMOUNT);
        harness.detectChanges();
        expect(apply.disabled).toBe(false);
        apply.click();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(original.isConnected).toBe(false);
        });
        nativeEditorButton(editor, 'MEAL_MANAGE.SAVE_BUTTON').click();
        await waitForDiaryAsync(harness);
        expect(api.update).toHaveBeenCalledExactlyOnceWith(
            MEAL_ID,
            expect.objectContaining({
                comment: ORIGINAL_NOTE,
                items: [
                    {
                        productId: PRODUCT_ID,
                        recipeId: null,
                        expectedProductRevision: 0,
                        expectedProductUnit: 'G',
                        amount: CORRECTED_AMOUNT,
                        origin: 'Manual',
                    },
                ],
            }),
            SAVED_REVISION,
        );
    });
});

describe('Routed meal recipe quantity validation', () => {
    it('keeps the saved recipe quantity until a cleared portion is corrected and applied', async () => {
        const api = setupEditorRoutes();
        const recipe = { ...createEmptyRecipeSnapshot(), id: entityId<'recipe'>('saved-soup'), name: 'Saved soup' };
        const savedServings = 1;
        const correctedServings = 1.5;
        const item: RecipeMealItem = {
            id: entityId<'meal-item'>('saved-recipe-item'),
            mealId: MEAL_ID,
            sourceType: MealSourceType.Recipe,
            recipe,
            product: null,
            amount: recipeServingsFromStored(savedServings),
        };
        const meal = { ...savedMeal(), items: [item] };
        api.getById.mockReturnValueOnce(of(meal));
        api.update.mockReturnValueOnce(of({ ...meal, items: [{ ...item, amount: recipeServingsFromStored(correctedServings) }] }));
        vi.spyOn(TestBed.inject(RecipeLookupService), 'getById').mockReturnValue(
            of({ id: recipe.id, servings: recipe.servings, steps: [] }),
        );

        const harness = await RouterTestingHarness.create(MEAL_URL);
        const editor = requireEditor(harness, 'fd-meal-edit');
        const dialog = openMealQuantityEditor(harness, editor);
        const amount = mealQuantityInput(dialog);
        const apply = nativeEditorButton(dialog, 'MEAL_MANAGE.MANUAL_ITEM_DIALOG_EDIT_SAVE');
        expect(amount.valueAsNumber).toBe(savedServings);

        amount.focus();
        amount.value = '';
        amount.dispatchEvent(new Event('input', { bubbles: true }));
        amount.blur();
        harness.detectChanges();
        expect(dialog.textContent).toContain('FORM_ERRORS.REQUIRED');
        expect(apply.disabled).toBe(true);
        apply.click();
        expect(dialog.isConnected).toBe(true);
        expect(api.update).not.toHaveBeenCalled();

        enterMealQuantity(amount, correctedServings);
        harness.detectChanges();
        expect(apply.disabled).toBe(false);
        apply.click();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(dialog.isConnected).toBe(false);
        });
        nativeEditorButton(editor, 'MEAL_MANAGE.SAVE_BUTTON').click();
        await waitForDiaryAsync(harness);
        expect(api.update).toHaveBeenCalledExactlyOnceWith(
            MEAL_ID,
            expect.objectContaining({ items: [{ productId: null, recipeId: recipe.id, amount: correctedServings, origin: 'Manual' }] }),
            SAVED_REVISION,
        );
    });
});

async function cancelEmptyMealPickerAsync(harness: RouterTestingHarness): Promise<void> {
    const close = await vi.waitFor(() => {
        harness.detectChanges();
        const panel = document.querySelector('fd-meal-manual-item-dialog fd-meal-picker');
        const button = panel?.querySelector<HTMLButtonElement>('button[aria-label="COMMON.CLOSE"]');
        if (panel === null || button === null || button === undefined) {
            throw new Error('Expected the manual meal picker');
        }
        expect(panel.querySelector<HTMLButtonElement>('fd-meal-picker-summary .bottom button')?.disabled).toBe(true);
        return button;
    });
    close.click();
    await vi.waitFor(() => {
        expect(close.isConnected).toBe(false);
    });
}

describe('Routed meal manual nutrition warning', () => {
    const enteredCalories = 300;
    const calculatedCalories = 120;
    const calculatedCarbs = 30;
    const warningSelector = '.nutrition-editor-messages__warning';

    it.each([
        { action: 'keep manual', manualCalories: enteredCalories, automatic: false },
        { action: 'correct manually', manualCalories: calculatedCalories, automatic: false },
        { action: 'switch to automatic', manualCalories: undefined, automatic: true },
    ] as const)('shows the calorie mismatch and lets the user $action', async ({ action, manualCalories, automatic }) => {
        const api = setupEditorRoutes();
        const meal = savedManualMeal(enteredCalories, calculatedCarbs);
        api.getById.mockReturnValueOnce(of(meal));
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', { NUTRITION_EDITOR: { CALORIES_MISMATCH_WARNING: 'Expected {{expected}}, entered {{actual}}' } });
        await firstValueFrom(translate.use('en'));
        const harness = await RouterTestingHarness.create(MEAL_URL);
        const editor = requireEditor(harness, 'fd-meal-edit');
        const calories = editor.querySelector<HTMLInputElement>('.nutrition-editor__input--calories input');
        if (calories === null) {
            throw new Error('Expected the meal calories control');
        }
        expect(calories.value).toBe(String(enteredCalories));
        expect(calories.readOnly).toBe(false);
        expect(editor.querySelector(warningSelector)?.textContent.trim()).toBe(
            `Expected ${calculatedCalories}, entered ${enteredCalories}`,
        );
        const save = nativeEditorButton(editor, 'MEAL_MANAGE.SAVE_BUTTON');
        expect(save.disabled).toBe(false);

        if (action === 'correct manually') {
            enterMealQuantity(calories, calculatedCalories);
        } else if (action === 'switch to automatic') {
            const mode = editor.querySelector<HTMLButtonElement>('.meal-manage__nutrition-toggle button');
            assert.isNotNull(mode);
            mode.click();
            harness.detectChanges();
            const menu = document.querySelector('[role="menu"]');
            assert.isNotNull(menu);
            nativeEditorButton(menu, 'MEAL_MANAGE.NUTRITION_MODE.AUTO').click();
        }
        harness.detectChanges();
        if (automatic) {
            expect(calories.isConnected).toBe(false);
            expect(editor.querySelector('fd-nutrition-editor')).toBeNull();
            expect(editor.querySelector('fd-meal-nutrition-sidebar .calories strong')?.textContent.trim()).toBe(String(calculatedCalories));
        } else {
            expect(calories.value).toBe(String(manualCalories));
            expect(calories.readOnly).toBe(false);
        }
        expect(editor.querySelector(warningSelector) !== null).toBe(action === 'keep manual');

        api.update.mockReturnValueOnce(of(meal));
        save.click();
        await waitForDiaryAsync(harness);
        expect(api.update).toHaveBeenCalledExactlyOnceWith(
            MEAL_ID,
            expect.objectContaining({
                isNutritionAutoCalculated: automatic,
                manualCalories,
                manualCarbs: automatic ? undefined : calculatedCarbs,
                items: [expect.objectContaining({ productId: PRODUCT_ID, amount: PRODUCT_AMOUNT })],
            }),
            SAVED_REVISION,
        );
    });
});

function savedManualMeal(calories: number, carbs: number): Meal {
    const productBaseAmount = 100;
    const productBaseCalories = 80;
    const productBaseCarbs = 20;
    const meal = savedMeal(ORIGINAL_NOTE, PRODUCT_AMOUNT, {
        ...createEmptyProductSnapshot(),
        id: PRODUCT_ID,
        name: 'Green apple',
        baseAmount: productBaseAmount,
        caloriesPerBase: productBaseCalories,
        carbsPerBase: productBaseCarbs,
    });
    return {
        ...meal,
        totalCalories: calories,
        totalProteins: 0,
        totalCarbs: carbs,
        isNutritionAutoCalculated: false,
        manualCalories: calories,
        manualProteins: 0,
        manualFats: 0,
        manualCarbs: carbs,
        manualAlcohol: 0,
    };
}

function openMealQuantityEditor(harness: RouterTestingHarness, editor: HTMLElement): HTMLElement {
    nativeEditorButton(editor, 'MEAL_MANAGE.MANUAL_ITEM_EDIT').click();
    harness.detectChanges();
    const dialog = document.querySelector('fd-meal-manual-item-dialog');
    if (!(dialog instanceof HTMLElement)) {
        throw new Error('Expected the meal quantity dialog');
    }
    return dialog;
}

function mealQuantityInput(dialog: HTMLElement): HTMLInputElement {
    const input = dialog.querySelector('input[type="number"]');
    if (!(input instanceof HTMLInputElement)) {
        throw new Error('Expected the editable meal quantity');
    }
    return input;
}

function enterMealQuantity(amount: HTMLInputElement, value: number): void {
    amount.focus();
    amount.value = String(value);
    amount.dispatchEvent(new Event('input', { bubbles: true }));
    amount.blur();
}

function requireEditor(harness: RouterTestingHarness, selector: string): HTMLElement {
    const editor = harness.routeNativeElement?.querySelector(selector);
    if (!(editor instanceof HTMLElement)) {
        throw new Error(`Expected a real lazy meal editor ${selector}`);
    }
    return editor;
}

function commentInput(editor: HTMLElement): HTMLTextAreaElement {
    const disclosure = editor.querySelector<HTMLDetailsElement>(MEAL_EXTRAS_SELECTOR);
    assert.isNotNull(disclosure);
    if (!disclosure.open) {
        const summary = disclosure.querySelector('summary');
        assert.isNotNull(summary);
        summary.click();
    }
    expect(disclosure.open).toBe(true);
    const comment = editor.querySelector('fd-meal-general-info textarea');
    if (!(comment instanceof HTMLTextAreaElement)) {
        throw new Error('Expected the meal comment field');
    }
    return comment;
}

function changeComment(comment: HTMLTextAreaElement, value: string): void {
    comment.value = value;
    comment.dispatchEvent(new Event('input', { bubbles: true }));
}

function selectMealEditorTime(editor: ParentNode, time: string): void {
    const dateFields = editor.querySelector<HTMLElement>('#meal-date-fields');
    assert.isNotNull(dateFields);
    if (dateFields.hasAttribute('hidden')) {
        const toggle = editor.querySelector<HTMLButtonElement>('.meal-manage__desktop-date button[aria-controls="meal-date-fields"]');
        assert.isNotNull(toggle);
        toggle.click();
        TestBed.tick();
    }
    expect(dateFields.hidden).toBe(false);
    const control = editor.querySelector<HTMLInputElement>('fd-ui-time-input input[role="combobox"]');
    if (control === null) {
        throw new Error('Expected the native meal time control');
    }
    control.click();
    TestBed.tick();
    const hours = document.querySelector('[role="group"][aria-label="MEAL_DETAILS.HOURS"]');
    const minutes = document.querySelector('[role="group"][aria-label="MEAL_DETAILS.MINUTES"]');
    if (hours === null || minutes === null) {
        throw new Error('Expected the rendered hours and minutes');
    }
    const [hour, minute] = time.split(':');
    assert.isDefined(hour);
    assert.isDefined(minute);
    nativeEditorButton(hours, hour).click();
    TestBed.tick();
    nativeEditorButton(minutes, minute).click();
    TestBed.tick();
    expect(control.value).toBe(time);
}

function satietyOption(host: ParentNode, label: string): HTMLButtonElement {
    const option = host.querySelector<HTMLButtonElement>(`fd-meal-satiety-fields button[role="radio"][aria-label^="${label}."]`);
    if (option === null) {
        throw new Error(`Expected the inline meal option "${label}"`);
    }
    return option;
}

function nativeEditorButton(host: ParentNode, label: string): HTMLButtonElement {
    const button = Array.from(host.querySelectorAll('button')).find(
        candidate => candidate.getAttribute('aria-label') === label || candidate.textContent.trim().endsWith(label),
    );
    if (button === undefined) {
        throw new Error(`Expected the native meal editor action ${label}`);
    }
    return button;
}

async function chooseDepartureAsync(harness: RouterTestingHarness, label: string): Promise<void> {
    const action = await vi.waitFor(() => {
        harness.detectChanges();
        const dialog = document.querySelector('fd-confirm-delete-dialog');
        if (dialog === null) {
            throw new Error('Expected the native discard confirmation');
        }
        return nativeEditorButton(dialog, label);
    });
    action.click();
}

async function waitForDiaryAsync(harness: RouterTestingHarness): Promise<void> {
    await vi.waitFor(
        () => {
            harness.detectChanges();
            expect(TestBed.inject(Router).url).toBe(MEALS_URL);
            expect(harness.routeNativeElement?.querySelector('fd-meal-list')).toBeInstanceOf(Element);
        },
        { timeout: LAZY_ROUTE_TIMEOUT_MS },
    );
}
