import { DOCUMENT } from '@angular/common';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, provideRouter, UrlSegment } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit';
import { BehaviorSubject, firstValueFrom, of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import ruCore from '../../../../../../../assets/i18n/ru/core.json';
import { provideAdminTranslateTesting } from '../../../../testing/admin-translate-testing';
import { adminCalendarDate, adminId, adminUtcInstant } from '../../../shared/models/semantics/admin-meaning';
import { AdminUsersService } from '../api/admin-users.service';
import { AdminUserPremiumGrantComponent } from '../components/admin-user-premium-grant';
import { AdminDiaryFeedbackDialogComponent } from '../dialogs/admin-diary-feedback-dialog';
import { AdminUserEditDialogComponent } from '../dialogs/admin-user-edit-dialog';
import { AdminUserImpersonationDialogComponent } from '../dialogs/admin-user-impersonation-dialog';
import { AdminUserNotificationDialogComponent } from '../dialogs/admin-user-notification-dialog';
import { AdminUserSetPasswordDialogComponent } from '../dialogs/admin-user-set-password-dialog';
import type { AdminDiaryFeedbackPreview } from '../models/admin-diary-feedback';
import type {
    AdminUser,
    AdminUserLoginEvent,
    AdminUserPremiumAccess,
    AdminUserRoleAuditEvent,
    PagedResponse,
} from '../models/admin-user.models';
import { AdminUserPageComponent } from './admin-user-page';

const EXPECTED_ACTION_COUNT = 3;

const ACTIVITY_PREVIEW_LIMIT = 3;

type UsersServiceMock = {
    getUser: ReturnType<typeof vi.fn>;
    getTester: ReturnType<typeof vi.fn>;
    setTester: ReturnType<typeof vi.fn>;
    getPremiumGrant: ReturnType<typeof vi.fn>;
    getLoginEvents: ReturnType<typeof vi.fn>;
    getUserRoleAudit: ReturnType<typeof vi.fn>;
    getDiaryFeedbackPreview: ReturnType<typeof vi.fn>;
};

type DialogServiceMock = {
    open: ReturnType<typeof vi.fn>;
};

type TestContext = {
    component: AdminUserPageComponent;
    fixture: ComponentFixture<AdminUserPageComponent>;
    usersService: UsersServiceMock;
    dialogs: DialogServiceMock;
    routeSegments: BehaviorSubject<UrlSegment[]>;
};

const baseUser: AdminUser = {
    id: adminId<'user'>('user-1'),
    email: 'jane@example.com',
    firstName: 'Jane',
    lastName: 'Doe',
    birthDate: adminCalendarDate('1991-01-02T00:00:00Z'),
    gender: 'Female',
    weightKg: 71,
    desiredWeightKg: 65,
    desiredWaistCm: null,
    heightCm: 174,
    activityLevel: 'Moderate',
    dailyCalorieTarget: 2100,
    proteinTarget: 120,
    fatTarget: 70,
    carbTarget: 220,
    fiberTarget: 30,
    stepGoal: 8000,
    waterGoal: 2000,
    hydrationGoal: null,
    calorieCyclingEnabled: true,
    mondayCalories: 2000,
    tuesdayCalories: 2100,
    wednesdayCalories: 2200,
    thursdayCalories: 2100,
    fridayCalories: 2000,
    saturdayCalories: 2300,
    sundayCalories: 1900,
    profileImage: null,
    profileImageAssetId: adminId<'image-asset'>('asset-1'),
    dashboardLayoutJson: '',
    language: 'en',
    theme: 'dark',
    uiStyle: 'compact',
    pushNotificationsEnabled: true,
    fastingPushNotificationsEnabled: false,
    socialPushNotificationsEnabled: true,
    fastingCheckInReminderHours: 12,
    fastingCheckInFollowUpReminderHours: 24,
    telegramUserId: 12345,
    isActive: true,
    isEmailConfirmed: true,
    hasPassword: true,
    createdOnUtc: adminUtcInstant('2026-01-01T00:00:00Z'),
    deletedAt: null,
    lastActiveAtUtc: adminUtcInstant('2026-02-01T00:00:00Z'),
    roles: ['User'],
    aiInputTokenLimit: 1000,
    aiOutputTokenLimit: 2000,
    aiConsentAcceptedAt: '2026-01-02T00:00:00Z',
};

const loginEvent: AdminUserLoginEvent = {
    id: adminId<'login-event'>('login-1'),
    userId: baseUser.id,
    userEmail: baseUser.email,
    authProvider: 'Password',
    maskedIpAddress: '127.0.0.*',
    userAgent: 'browser',
    browserName: 'Chrome',
    browserVersion: '120',
    operatingSystem: 'Windows',
    deviceType: 'Desktop',
    loggedInAtUtc: adminUtcInstant('2026-02-02T00:00:00Z'),
};

const roleAuditEvent: AdminUserRoleAuditEvent = {
    id: adminId<'role-audit-event'>('role-1'),
    userId: baseUser.id,
    roleName: 'Support',
    action: 'Added',
    actorUserId: adminId<'user'>('actor-1'),
    actorEmail: 'admin@example.com',
    source: 'AdminPanel',
    occurredAtUtc: adminUtcInstant('2026-02-03T00:00:00Z'),
};

function pagedLogins(items: AdminUserLoginEvent[]): PagedResponse<AdminUserLoginEvent> {
    return {
        items,
        page: 1,
        limit: ACTIVITY_PREVIEW_LIMIT,
        totalPages: 1,
        totalItems: items.length,
    };
}

function host(fixture: ComponentFixture<AdminUserPageComponent>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
}

function detailField(fixture: ComponentFixture<AdminUserPageComponent>, label: string): string | null | undefined {
    const term = [...host(fixture).querySelectorAll('dt')].find(field => field.textContent === label);
    return term?.nextElementSibling?.textContent;
}

function createUsersServiceMock(): UsersServiceMock {
    return {
        getUser: vi.fn().mockReturnValue(of(baseUser)),
        getTester: vi.fn().mockReturnValue(of(false)),
        setTester: vi.fn().mockReturnValue(of(true)),
        getPremiumGrant: vi.fn().mockReturnValue(of(null)),
        getLoginEvents: vi.fn().mockReturnValue(of(pagedLogins([loginEvent]))),
        getUserRoleAudit: vi.fn().mockReturnValue(of([roleAuditEvent])),
        getDiaryFeedbackPreview: vi.fn().mockReturnValue(
            of({
                status: 'ready',
                recipient: 'jane@example.com',
                language: 'en',
                subject: 'How was the diary?',
                htmlBody: '<p>How was the diary?</p>',
                textBody: 'How was the diary?',
                confirmationToken: 'feedback-token',
            } satisfies AdminDiaryFeedbackPreview),
        ),
    };
}

async function createContextAsync(configure?: (usersService: UsersServiceMock) => void, initialUser = baseUser): Promise<TestContext> {
    const routeSegments = new BehaviorSubject([new UrlSegment(initialUser.id, {})]);
    const usersService = createUsersServiceMock();
    const dialogs: DialogServiceMock = { open: vi.fn().mockReturnValue({ afterClosed: () => of(false) }) };
    configure?.(usersService);

    await TestBed.configureTestingModule({
        imports: [AdminUserPageComponent],
        providers: [
            provideAdminTranslateTesting(),
            { provide: AdminUsersService, useValue: usersService },
            provideRouter([]),
            { provide: FdUiDialogService, useValue: dialogs },
            { provide: ActivatedRoute, useValue: { url: routeSegments } },
        ],
    }).compileComponents();

    const fixture = TestBed.createComponent(AdminUserPageComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    return { component, fixture, usersService, dialogs, routeSegments };
}

function testerSwitch(fixture: ComponentFixture<AdminUserPageComponent>): HTMLButtonElement {
    const button = host(fixture).querySelector('button[role="switch"][aria-label="Tester"]');
    if (!(button instanceof HTMLButtonElement)) {
        throw new Error('Expected tester switch');
    }
    return button;
}

it('keeps the last confirmed tester status when saving fails and supports retry', async () => {
    const { fixture, usersService } = await createContextAsync(users => {
        users.setTester.mockReturnValueOnce(throwError(() => new Error('offline')));
    });
    await fixture.whenStable();
    testerSwitch(fixture).click();
    await fixture.whenStable();
    expect(testerSwitch(fixture).getAttribute('aria-checked')).toBe('false');
    expect(host(fixture).querySelector('fd-admin-user-tester [role=alert]')).toBeInstanceOf(HTMLElement);
    testerSwitch(fixture).click();
    await fixture.whenStable();
    expect(testerSwitch(fixture).getAttribute('aria-checked')).toBe('true');
    expect(host(fixture).querySelector('fd-admin-user-tester [role=alert]')).toBeNull();
    expect(usersService.setTester.mock.calls).toEqual([
        [baseUser.id, true],
        [baseUser.id, true],
    ]);
});

it.each(['success', 'failure'])('ignores a delayed tester %s after navigating to another account', async outcome => {
    const pending = new Subject<boolean>();
    const { fixture, usersService, routeSegments } = await createContextAsync(users => users.setTester.mockReturnValueOnce(pending));
    await fixture.whenStable();
    testerSwitch(fixture).click();
    testerSwitch(fixture).click();
    fixture.detectChanges();
    expect(usersService.setTester.mock.calls).toEqual([[baseUser.id, true]]);
    expect(testerSwitch(fixture).disabled).toBe(true);

    const other = { ...baseUser, id: adminId<'user'>('other') };
    usersService.getUser.mockReturnValueOnce(of(other));
    routeSegments.next([new UrlSegment(other.id, {})]);
    await fixture.whenStable();
    expect(usersService.getTester).toHaveBeenLastCalledWith(other.id);
    if (outcome === 'failure') {
        pending.error(new Error('offline'));
    } else {
        pending.next(true);
        pending.complete();
    }
    await fixture.whenStable();
    expect(host(fixture).querySelector('fd-admin-user-tester [role=alert]')).toBeNull();
    expect(testerSwitch(fixture).getAttribute('aria-checked')).toBe('false');
    expect(testerSwitch(fixture).disabled).toBe(false);
});

describe('AdminUserPageComponent avatars', () => {
    it('renders an external HTTPS avatar and falls back to initials after a loading error', async () => {
        const account = { ...baseUser, profileImage: 'https://images.example.test/avatar.png' };
        const { fixture, component } = await createContextAsync(users => {
            users.getUser.mockReturnValue(of(account));
        });
        const image = host(fixture).querySelector<HTMLImageElement>('img.admin-user-details__avatar');
        expect(image?.src).toBe(account.profileImage);
        expect(image?.getAttribute('referrerpolicy')).toBe('no-referrer');

        image?.dispatchEvent(new Event('error'));
        fixture.detectChanges();

        expect(host(fixture).querySelector('img.admin-user-details__avatar')).toBeNull();
        expect(host(fixture).querySelector('.admin-user-details__avatar--initials')?.textContent).toBe('JD');

        component['reload']();
        fixture.detectChanges();
        expect(host(fixture).querySelector<HTMLImageElement>('img.admin-user-details__avatar')?.src).toBe(account.profileImage);
    });

    it('does not request an insecure remote avatar', async () => {
        const { fixture } = await createContextAsync(users => {
            users.getUser.mockReturnValue(of({ ...baseUser, profileImage: 'http://images.example.test/avatar.png' }));
        });

        expect(host(fixture).querySelector('img.admin-user-details__avatar')).toBeNull();
        expect(host(fixture).querySelector('.admin-user-details__avatar--initials')?.textContent).toBe('JD');
    });

    it('does not apply an old avatar error to a different account', async () => {
        const avatar = 'https://images.example.test/avatar.png';
        const first = { ...baseUser, profileImage: avatar };
        const { component, fixture, usersService, routeSegments } = await createContextAsync(users => {
            users.getUser.mockReturnValueOnce(of(first));
        });
        const next = { ...baseUser, id: adminId<'user'>('next-user'), profileImage: avatar };
        usersService.getUser.mockReturnValueOnce(of(next));
        routeSegments.next([new UrlSegment(next.id, {})]);
        fixture.detectChanges();

        component['onAvatarError'](first.id, avatar);
        fixture.detectChanges();

        expect(host(fixture).querySelector<HTMLImageElement>('img.admin-user-details__avatar')?.src).toBe(avatar);
    });
});

const INACTIVE_PREMIUM_ACCESS: AdminUserPremiumAccess = {
    hasSubscriptionAccess: false,
    subscriptionPeriodEndsAtUtc: null,
    hasRoleAccess: false,
    roleEndsAtUtc: null,
    hasManualAccess: false,
    manualGrantEndsAtUtc: null,
    hasTrialAccess: false,
    hasTrialEnded: false,
    trialStartedAtUtc: null,
    trialEndsAtUtc: null,
};
const TRIAL_START = adminUtcInstant('2030-03-07T06:00:00Z');
const ACCESS_END = adminUtcInstant('2030-03-14T06:00:00Z');

it('shows a subscription and the completed trial in Russian', async () => {
    const { fixture } = await createContextAsync(usersService => {
        usersService.getUser.mockReturnValueOnce(
            of({
                ...baseUser,
                premiumAccess: {
                    ...INACTIVE_PREMIUM_ACCESS,
                    hasSubscriptionAccess: true,
                    subscriptionPeriodEndsAtUtc: adminUtcInstant('2026-03-01T00:00:00Z'),
                    hasTrialEnded: true,
                    trialStartedAtUtc: adminUtcInstant('2026-01-24T14:00:00Z'),
                    trialEndsAtUtc: adminUtcInstant('2026-01-31T14:00:00Z'),
                },
            }),
        );
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('ru', ruCore);
    await firstValueFrom(translate.use('ru'));
    fixture.detectChanges();

    expect(host(fixture).textContent).toContain('Премиум-доступ');
    expect(detailField(fixture, 'Триал')).toBe('Завершён');
    expect(detailField(fixture, 'Начало триала (UTC)')).toContain('2026');
    expect(detailField(fixture, 'Окончание триала (UTC)')).toContain('2026');
    expect(detailField(fixture, 'Конец периода подписки (UTC)')).toContain('2026');
});

it.each([
    { name: 'unused trial', access: {}, trialLabel: 'Не активирован', hasNoAccess: true },
    { name: 'trial missing its end date', access: { trialStartedAtUtc: TRIAL_START }, trialLabel: 'Неактивен', hasNoAccess: true },
    {
        name: 'running trial',
        access: { hasTrialAccess: true, trialStartedAtUtc: TRIAL_START, trialEndsAtUtc: ACCESS_END },
        trialLabel: 'Активен',
        hasNoAccess: false,
    },
])('shows $name and the current access state on the card', async ({ access, trialLabel, hasNoAccess }) => {
    const account = { ...baseUser, premiumAccess: { ...INACTIVE_PREMIUM_ACCESS, ...access } };
    const { fixture } = await createContextAsync(service => service.getUser.mockReturnValue(of(account)));
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('ru', ruCore);
    await firstValueFrom(translate.use('ru'));
    fixture.detectChanges();

    expect(detailField(fixture, 'Триал')).toBe(trialLabel);
    expect(detailField(fixture, 'Текущий доступ')).toBe(hasNoAccess ? 'Нет активного доступа' : undefined);
});

it.each([
    { name: 'indefinite', date: null, label: 'Бессрочно' },
    { name: 'time-limited', date: ACCESS_END, label: '2030' },
])('shows both a manual grant and the $name assigned role', async ({ date, label }) => {
    const premiumAccess = {
        ...INACTIVE_PREMIUM_ACCESS,
        hasRoleAccess: true,
        roleEndsAtUtc: date,
        hasManualAccess: true,
        manualGrantEndsAtUtc: ACCESS_END,
    };
    const { fixture } = await createContextAsync(service => service.getUser.mockReturnValue(of({ ...baseUser, premiumAccess })));
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('ru', ruCore);
    await firstValueFrom(translate.use('ru'));
    fixture.detectChanges();

    expect(detailField(fixture, 'Ручной доступ до (UTC)')).toContain('2030');
    expect(detailField(fixture, 'Роль Premium')).toContain(label);
});

it('refreshes the account details after the manual grant component reports a saved change', async () => {
    const { fixture, usersService } = await createContextAsync();
    const grantPanel = fixture.debugElement.query(By.directive(AdminUserPremiumGrantComponent))
        .componentInstance as AdminUserPremiumGrantComponent;
    const premiumAccess = { ...INACTIVE_PREMIUM_ACCESS, hasManualAccess: true, manualGrantEndsAtUtc: ACCESS_END };
    usersService.getUser.mockReturnValueOnce(of({ ...baseUser, premiumAccess }));
    grantPanel.grantChanged.emit();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(usersService.getUser.mock.calls).toEqual([[baseUser.id], [baseUser.id]]);
    expect(host(fixture).textContent).toContain('2030');
});

describe('AdminUserPageComponent', () => {
    it.each([
        { mealCount: 5, activeDayCount: 2, lastMealAddedAtUtc: adminUtcInstant('2026-01-29T23:45:00Z') },
        { mealCount: 0, activeDayCount: 0, lastMealAddedAtUtc: null },
    ])('renders the localized diary summary with $mealCount entries', async diaryActivity => {
        const { fixture } = await createContextAsync(usersService => {
            usersService.getUser.mockReturnValueOnce(of({ ...baseUser, diaryActivity }));
        });
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('ru', ruCore);
        await firstValueFrom(translate.use('ru'));
        fixture.detectChanges();

        expect(host(fixture).textContent).toContain('Активность дневника');
        expect(detailField(fixture, 'Всего записей')).toBe(String(diaryActivity.mealCount));
        expect(detailField(fixture, 'Дней с добавлениями (UTC)')).toBe(String(diaryActivity.activeDayCount));
        expect(detailField(fixture, 'Последняя запись добавлена')).toBe(
            diaryActivity.lastMealAddedAtUtc === null
                ? 'Записей ещё нет'
                : new Date(diaryActivity.lastMealAddedAtUtc).toLocaleString('ru', { timeZone: 'UTC' }),
        );
        expect(host(fixture).textContent).not.toContain('\uFFFD');
    });

    it('renders a Telegram-only account without email or names', async () => {
        const telegramUser: AdminUser = {
            ...baseUser,
            email: null,
            firstName: '',
            lastName: '',
            hasPassword: false,
            isEmailConfirmed: false,
        };
        const { component, fixture } = await createContextAsync(usersService => {
            usersService.getUser.mockReturnValueOnce(of(telegramUser));
        }, telegramUser);

        expect(host(fixture).querySelector('.admin-user-details__avatar--initials')?.textContent).toBe('?');
        expect(detailField(fixture, 'Email')).toBe('-');
        expect(component['failed']()).toBe(false);
        expect(host(fixture).textContent).not.toContain('Could not load user details.');
    });

    it('loads user details and activity preview', async () => {
        const { fixture, component, usersService } = await createContextAsync();

        expect(component).toBeTruthy();
        expect(usersService.getUser).toHaveBeenCalledWith(baseUser.id);
        expect(usersService.getLoginEvents).toHaveBeenCalledWith(1, ACTIVITY_PREVIEW_LIMIT, null, { userId: baseUser.id });
        expect(usersService.getUserRoleAudit).toHaveBeenCalledWith(baseUser.id);
        expect(host(fixture).querySelector('[role="status"]')).toBeNull();
        expect(component['failed']()).toBe(false);
        expect(host(fixture).textContent).toContain(baseUser.email);
        expect(host(fixture).textContent).toContain('Role history');
    });

    it('shows an error when user details fail to load', async () => {
        const { component, fixture, usersService } = await createContextAsync(service => {
            service.getUser.mockReturnValueOnce(throwError(() => new Error('details failed')));
        });

        expect(component['failed']()).toBe(true);
        expect(host(fixture).querySelector('fd-admin-load-error')).not.toBeNull();
        expect(usersService.getLoginEvents).not.toHaveBeenCalled();
        expect(usersService.getUserRoleAudit).not.toHaveBeenCalled();
    });
});

describe('Admin account activity preview failures', () => {
    it.each([
        {
            request: 'getLoginEvents',
            sibling: 'getUserRoleAudit',
            title: 'Last logins',
            siblingTitle: 'Role history',
            content: roleAuditEvent.roleName,
            recovered: loginEvent.authProvider,
        },
        {
            request: 'getUserRoleAudit',
            sibling: 'getLoginEvents',
            title: 'Role history',
            siblingTitle: 'Last logins',
            content: loginEvent.authProvider,
            recovered: roleAuditEvent.roleName,
        },
    ] as const)(
        'retries only $request when the other activity section succeeds',
        async ({ request, sibling, title, siblingTitle, content, recovered }) => {
            const { fixture, usersService } = await createContextAsync(service => {
                service[request].mockReturnValueOnce(throwError(() => new Error('activity unavailable')));
            });
            const sections = [...host(fixture).querySelectorAll('section')];
            const failedSection = sections.find(section => section.querySelector('h3')?.textContent === title);
            const siblingSection = sections.find(section => section.querySelector('h3')?.textContent === siblingTitle);
            const failedRequest = usersService[request].mock.lastCall;

            expect(detailField(fixture, 'Email')).toBe(baseUser.email);
            expect(failedSection?.querySelector('[role="alert"]')?.textContent ?? '').toContain('Could not load data. Please try again.');
            expect(siblingSection?.textContent).toContain(content);
            expect(siblingSection?.querySelector('fd-admin-load-error')).toBeNull();
            failedSection?.querySelector<HTMLButtonElement>('fd-admin-load-error button')?.click();
            await fixture.whenStable();
            fixture.detectChanges();

            expect(usersService[request].mock.calls).toEqual([failedRequest, failedRequest]);
            expect(usersService[sibling]).toHaveBeenCalledOnce();
            expect(usersService.getUser).toHaveBeenCalledOnce();
            expect(failedSection?.textContent).toContain(recovered);
            expect(failedSection?.querySelector('fd-admin-load-error')).toBeNull();
        },
    );
});

describe('Account page diary feedback', () => {
    it('disables the action after confirming the current user’s feedback email', async () => {
        const { fixture, dialogs } = await createContextAsync();
        const open = (): HTMLButtonElement | undefined =>
            [...host(fixture).querySelectorAll('button')].find(button => button.textContent.includes('Request diary feedback'));
        dialogs.open.mockReturnValueOnce({ afterClosed: () => of(false) });
        open()?.click();
        fixture.detectChanges();
        expect(open()).toBeDefined();

        dialogs.open.mockReturnValueOnce({ afterClosed: () => of(true) });
        open()?.click();
        fixture.detectChanges();
        expect(dialogs.open).toHaveBeenLastCalledWith(AdminDiaryFeedbackDialogComponent, { size: 'md', data: baseUser.id });
        const requested = [...host(fixture).querySelectorAll('button')].find(button => button.textContent.includes('Feedback requested'));
        expect(requested?.disabled).toBe(true);
        requested?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(dialogs.open).toHaveBeenCalledTimes(2);
    });

    it('disables an existing request when opening the account, including while loading its status', async () => {
        const preview = new Subject<AdminDiaryFeedbackPreview>();
        const { fixture, dialogs, usersService } = await createContextAsync(users => {
            users.getDiaryFeedbackPreview.mockReturnValue(preview);
        });
        const action = [...host(fixture).querySelectorAll('button')].find(button => button.textContent.includes('Request diary feedback'));
        expect(usersService.getDiaryFeedbackPreview).toHaveBeenCalledWith(baseUser.id);
        expect(action?.disabled).toBe(true);

        preview.next({ status: 'queued' });
        preview.complete();
        await fixture.whenStable();
        fixture.detectChanges();

        expect(action?.textContent).toContain('Feedback requested');
        expect(action?.querySelector('fd-ui-icon')?.textContent).toContain('check');
        expect(action?.disabled).toBe(true);
        action?.click();
        expect(dialogs.open).not.toHaveBeenCalled();

        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('ru', ruCore);
        await firstValueFrom(translate.use('ru'));
        fixture.detectChanges();
        expect(action?.textContent).toContain('Отзыв запрошен');
    });

    it('rechecks the feedback status after closing a dialog with an unknown result', async () => {
        const { fixture, dialogs, usersService } = await createContextAsync();
        const action = [...host(fixture).querySelectorAll('button')].find(button => button.textContent.includes('Request diary feedback'));
        expect(action).toBeDefined();
        dialogs.open.mockReturnValueOnce({ afterClosed: () => of(undefined) });
        usersService.getDiaryFeedbackPreview.mockReturnValueOnce(of({ status: 'queued' }));

        action?.click();
        await fixture.whenStable();
        fixture.detectChanges();

        expect(usersService.getDiaryFeedbackPreview).toHaveBeenCalledTimes(2);
        expect(action?.textContent).toContain('Feedback requested');
    });

    it('ignores a feedback confirmation for the previous account after navigation', async () => {
        const { fixture, dialogs, routeSegments, usersService } = await createContextAsync();
        const closed = new Subject<boolean>();
        dialogs.open.mockReturnValueOnce({ afterClosed: () => closed });
        const open = [...host(fixture).querySelectorAll('button')].find(button => button.textContent.includes('Request diary feedback'));
        expect(open).toBeDefined();
        open?.click();
        const next = { ...baseUser, id: adminId<'user'>('other-account'), email: 'other@example.com' };
        usersService.getUser.mockReturnValueOnce(of(next));
        routeSegments.next([new UrlSegment(next.id, {})]);
        closed.next(true);
        closed.complete();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(host(fixture).textContent).toContain(next.email);
        expect(host(fixture).textContent).not.toContain('Feedback requested');
    });
});

describe('AdminUserPageComponent actions and navigation', () => {
    it('opens test notifications for the selected active user', async () => {
        const { component, dialogs } = await createContextAsync();
        component['sendNotification'](baseUser);
        expect(dialogs.open).toHaveBeenCalledWith(AdminUserNotificationDialogComponent, { size: 'sm', data: baseUser });
    });

    it('disables notifications for inactive and deleted users', async () => {
        const { component, dialogs, fixture, usersService } = await createContextAsync();
        for (const user of [
            { ...baseUser, isActive: false },
            { ...baseUser, deletedAt: adminUtcInstant('2026-10-31T12:00:00Z') },
        ]) {
            usersService.getUser.mockReturnValueOnce(of(user));
            component['reload']();
            await fixture.whenStable();
            expect(component['canNotify']()).toBe(false);
            component['sendNotification'](user);
        }
        expect(dialogs.open).not.toHaveBeenCalled();
    });
    it('exposes edit, password and impersonation actions directly on the page', async () => {
        const { component, dialogs, fixture, usersService } = await createContextAsync();
        dialogs.open.mockReturnValue({ afterClosed: () => of(true) });
        component['edit'](baseUser);
        fixture.detectChanges();
        await fixture.whenStable();
        component['setPassword'](baseUser);
        fixture.detectChanges();
        await fixture.whenStable();
        expect(dialogs.open).toHaveBeenCalledWith(AdminUserEditDialogComponent, { size: 'sm', data: baseUser });
        expect(dialogs.open).toHaveBeenCalledWith(AdminUserSetPasswordDialogComponent, { size: 'sm', data: baseUser });
        expect(usersService.getUser).toHaveBeenCalledTimes(EXPECTED_ACTION_COUNT);
        dialogs.open.mockReturnValue({ afterClosed: () => of(null) });
        component['impersonate'](baseUser);
        expect(dialogs.open).toHaveBeenCalledWith(AdminUserImpersonationDialogComponent, { size: 'sm', data: baseUser });
    });

    it('passes the impersonation code in the URL fragment', async () => {
        const { component, dialogs } = await createContextAsync();
        const view = TestBed.inject(DOCUMENT).defaultView;
        if (view === null) {
            throw new Error('A browser window is required for the handoff test');
        }
        const open = vi.spyOn(view, 'open').mockReturnValue(null);
        dialogs.open.mockReturnValue({ afterClosed: () => of({ code: 'one-time-code' }) });

        component['impersonate'](baseUser);

        expect(open).toHaveBeenCalledOnce();
        const destination = new URL(String(open.mock.calls[0]?.[0]));
        expect(destination.searchParams.has('impersonationCode')).toBe(false);
        expect(new URLSearchParams(destination.hash.slice(1)).get('impersonationCode')).toBe('one-time-code');
        open.mockRestore();
    });
});

describe('AdminUserPageComponent account ownership', () => {
    it('clears the account without issuing a request when its route segment disappears', async () => {
        const { component, fixture, routeSegments, usersService } = await createContextAsync();
        await fixture.whenStable();
        expect(host(fixture).querySelector('h1')?.textContent).toContain(baseUser.email);
        routeSegments.next([]);
        fixture.detectChanges();
        await fixture.whenStable();

        expect(host(fixture).querySelector('fd-admin-load-error')).toBeInstanceOf(HTMLElement);
        expect(host(fixture).querySelector('h1')).toBeNull();
        expect(component['details']()).toBeNull();
        expect(usersService.getUser).toHaveBeenCalledOnce();
    });

    it('drops stale activity when navigating to a different account', async () => {
        const pendingLogins = new Subject<PagedResponse<AdminUserLoginEvent>>();
        const { component, fixture, usersService, routeSegments } = await createContextAsync(facade => {
            facade.getLoginEvents.mockReturnValueOnce(pendingLogins);
        });
        await vi.waitFor(() => {
            expect(pendingLogins.observed).toBe(true);
        });
        expect(host(fixture).querySelector('[role="status"]')?.textContent).toContain('Loading…');
        expect(host(fixture).querySelector('.admin-user-details__audit-list')?.textContent).toContain(roleAuditEvent.roleName);
        const nextUser = { ...baseUser, id: 'user-2', email: 'second@example.com' };
        usersService.getUser.mockReturnValueOnce(of(nextUser));
        usersService.getLoginEvents.mockReturnValueOnce(of(pagedLogins([])));
        usersService.getUserRoleAudit.mockReturnValueOnce(of([]));
        routeSegments.next([new UrlSegment(nextUser.id, {})]);
        fixture.detectChanges();
        await fixture.whenStable();
        expect(pendingLogins.observed).toBe(false);
        pendingLogins.next(pagedLogins([loginEvent]));
        pendingLogins.complete();
        expect(component['user']()?.id).toBe(nextUser.id);
        expect(component['loginEvents']()).toEqual([]);
        expect(component['roleAuditEvents']()).toEqual([]);
    });

    it('disables impersonation for admin and deleted users', async () => {
        const adminUser: AdminUser = { ...baseUser, roles: ['Admin'] };
        const { component, fixture, usersService } = await createContextAsync(service => {
            service.getUser.mockReturnValueOnce(of(adminUser));
        }, adminUser);

        expect(component['canImpersonate']()).toBe(false);

        usersService.getUser.mockReturnValueOnce(of({ ...baseUser, deletedAt: adminUtcInstant('2026-03-01T00:00:00Z') }));
        component['reload']();
        await fixture.whenStable();

        expect(component['canImpersonate']()).toBe(false);
    });
});

describe('Admin account detail fallback fields', () => {
    it('formats initials and fallback fields', async () => {
        const { fixture, usersService, routeSegments } = await createContextAsync();

        expect(host(fixture).querySelector('.admin-user-details__avatar--initials')?.textContent).toBe('JD');
        expect(detailField(fixture, 'Roles')).toBe('User');

        const alternate = {
            ...baseUser,
            id: adminId<'user'>('fallback-user'),
            firstName: '',
            lastName: '',
            email: 'fallback@example.com',
            roles: [],
        };
        usersService.getUser.mockReturnValueOnce(of(alternate));
        routeSegments.next([new UrlSegment(alternate.id, {})]);
        fixture.detectChanges();

        expect(host(fixture).querySelector('.admin-user-details__avatar--initials')?.textContent).toBe('F');
        expect(detailField(fixture, 'Roles')).toBe('-');
    });
});

describe('Admin account detail action results', () => {
    it('ignores a click on a stale impersonation button while changing to an admin account', async () => {
        const { fixture, dialogs, usersService, routeSegments } = await createContextAsync();
        const action = [...host(fixture).querySelectorAll('button')].find(button => button.textContent.trim() === 'Impersonate');
        if (action === undefined) {
            throw new Error('Expected the impersonation action.');
        }
        const admin = { ...baseUser, id: adminId<'user'>('other-admin'), email: 'other-admin@example.test', roles: ['Admin'] };
        usersService.getUser.mockReturnValueOnce(of(admin));
        routeSegments.next([new UrlSegment(admin.id, {})]);

        expect(action.disabled).toBe(false);
        action.click();
        expect(dialogs.open).not.toHaveBeenCalled();

        fixture.detectChanges();
        expect(action.disabled).toBe(true);
        expect(host(fixture).querySelector('h1')?.textContent).toBe(admin.email);
    });

    it.each([
        { label: 'Edit account', dialog: AdminUserEditDialogComponent },
        { label: 'Set password', dialog: AdminUserSetPasswordDialogComponent },
    ])('reloads the visible account after a successful $label but keeps it on cancellation', async ({ label, dialog }) => {
        const { fixture, dialogs, usersService } = await createContextAsync();
        const action = [...host(fixture).querySelectorAll('button')].find(button => button.textContent.trim() === label);
        if (action === undefined) {
            throw new Error(`Expected the ${label} action.`);
        }
        action.click();
        expect(dialogs.open).toHaveBeenCalledWith(dialog, { size: 'sm', data: baseUser });
        expect(usersService.getUser).toHaveBeenCalledOnce();

        const pending = new Subject<AdminUser>();
        usersService.getUser.mockReturnValueOnce(pending);
        dialogs.open.mockReturnValueOnce({ afterClosed: () => of(true) });
        action.click();
        fixture.detectChanges();
        expect(host(fixture).querySelector('.fd-ui-card[aria-busy="true"] [inert] .admin-card-placeholder')).not.toBeNull();
        expect(host(fixture).querySelector('h1')).toBeNull();

        pending.next({ ...baseUser, email: 'updated@example.test' });
        pending.complete();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(host(fixture).querySelector('h1')?.textContent).toBe('updated@example.test');
        expect(usersService.getUser).toHaveBeenLastCalledWith(baseUser.id);
        const loginRequest = [1, ACTIVITY_PREVIEW_LIMIT, null, { userId: baseUser.id }];
        expect(usersService.getLoginEvents.mock.calls).toEqual([loginRequest, loginRequest]);
        expect(usersService.getUserRoleAudit.mock.calls).toEqual([[baseUser.id], [baseUser.id]]);
    });

    it('does not open dialogs or show Premium grant controls for a deleted account', async () => {
        const account = { ...baseUser, deletedAt: adminUtcInstant('2026-03-01T00:00:00Z') };
        const { fixture, dialogs } = await createContextAsync(users => {
            users.getUser.mockReturnValueOnce(of(account));
        });
        const root = host(fixture);
        for (const label of ['Test notification', 'Impersonate']) {
            const action = [...root.querySelectorAll('button')].find(button => button.textContent.trim() === label);
            if (action === undefined) {
                throw new Error(`Expected the ${label} action.`);
            }
            expect(action.disabled).toBe(true);
            action.click();
        }
        expect(dialogs.open).not.toHaveBeenCalled();
        expect(root.querySelector('fd-admin-user-premium-grant')).toBeNull();
        expect(root.querySelector('fd-admin-user-tester')).toBeNull();
    });
});
