import { DOCUMENT, Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { NavigationEnd, provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDateInputComponent, FdUiTableColumnsDialogComponent } from 'fd-ui-kit';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiSelectComponent } from 'fd-ui-kit/select/fd-ui-select';
import { filter, firstValueFrom, of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import enCore from '../../../../../../../assets/i18n/en/core.json';
import ruCore from '../../../../../../../assets/i18n/ru/core.json';
import { stubScrollIntoView } from '../../../../../../../src/testing/dom-testing';
import { provideTranslateTesting } from '../../../../../../../src/testing/translate-testing.module';
import { adminId, adminUtcInstant } from '../../../shared/models/semantics/admin-meaning';
import { AdminAuthService } from '../../admin-auth/contracts/admin-session';
import { AdminUsersFacade } from '../lib/admin-users.facade';
import type { AdminUser, AdminUserPremiumAccess, PagedResponse } from '../models/admin-user.models';
import { ADMIN_USERS_TABLE } from '../models/admin-users-table.models';
import { AdminUsersComponent } from './admin-users';

const EXPECTED_ACTION_COUNT = 3;

const FIRST_PAGE = 1;
const SECOND_PAGE = 2;
const PAGE_SIZE = 20;
const USER_TOTAL_ITEMS = 21;
const OUT_OF_RANGE_PAGE = 99;
const TELEGRAM_ID = 794_221;

let component: AdminUsersComponent;
let fixture: RouterTestingHarness['fixture'];
let usersService: {
    getUsers: ReturnType<typeof vi.fn>;
};
let dialogService: { open: ReturnType<typeof vi.fn> };

const pagedUsers: PagedResponse<AdminUser> = {
    items: [
        {
            id: adminId<'user'>('u1'),
            email: 'user@example.com',
            username: 'alex',
            isActive: true,
            isEmailConfirmed: true,
            createdOnUtc: adminUtcInstant('2026-01-01T00:00:00Z'),
            lastActiveAtUtc: adminUtcInstant('2026-05-23T02:06:10Z'),
            roles: ['Admin'],
        },
    ],
    page: FIRST_PAGE,
    limit: PAGE_SIZE,
    totalPages: SECOND_PAGE,
    totalItems: USER_TOTAL_ITEMS,
};

const TABLE_PREMIUM_END = adminUtcInstant('2030-03-14T06:00:00Z');
const NO_PREMIUM_ACCESS: AdminUserPremiumAccess = {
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

const PREMIUM_TABLE_CASES = [
    {
        access: { hasSubscriptionAccess: true, subscriptionPeriodEndsAtUtc: TABLE_PREMIUM_END },
        text: 'Subscription · period ends Mar 14, 2030',
    },
    { access: { hasSubscriptionAccess: true, hasTrialAccess: true, trialEndsAtUtc: TABLE_PREMIUM_END }, text: 'Subscription' },
    { access: { hasManualAccess: true, manualGrantEndsAtUtc: TABLE_PREMIUM_END }, text: 'Manual access until Mar 14, 2030' },
    { access: { hasManualAccess: true, hasRoleAccess: true }, text: 'Premium role · no expiry' },
    { access: { hasRoleAccess: true, roleEndsAtUtc: TABLE_PREMIUM_END }, text: 'Premium role until Mar 14, 2030' },
    { access: { hasTrialAccess: true, trialEndsAtUtc: TABLE_PREMIUM_END }, text: 'Trial until Mar 14, 2030' },
    { access: { hasTrialEnded: true, trialEndsAtUtc: TABLE_PREMIUM_END }, text: 'Trial ended Mar 14, 2030' },
    { access: { hasTrialAccess: true }, text: 'No active access' },
    { access: { hasTrialEnded: true }, text: 'No active access' },
    { access: {}, text: 'No active access' },
    { access: null, text: '—' },
] satisfies Array<{ access: Partial<AdminUserPremiumAccess> | null; text: string }>;

it('renders Premium sources and dates in the Accounts column, including incomplete and earlier API responses', async () => {
    await setupComponentAsync();
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', enCore);
    await firstValueFrom(translate.use('en'));
    const first = pagedUsers.items[0];
    const items = [
        ...PREMIUM_TABLE_CASES.map(({ access }, index) => ({
            ...first,
            id: adminId<'user'>(`premium-${index}`),
            premiumAccess: access === null ? null : { ...NO_PREMIUM_ACCESS, ...access },
        })),
        first,
    ];
    usersService.getUsers.mockReturnValueOnce(of({ ...pagedUsers, items }));
    component['loadUsers']();
    await fixture.whenStable();
    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    const column = [...element.querySelectorAll('th')].findIndex(cell => cell.textContent.trim() === 'Premium access');
    expect(column).toBeGreaterThanOrEqual(0);
    const labels = [...element.querySelectorAll<HTMLTableRowElement>('tbody tr')].map(row => row.cells.item(column)?.textContent.trim());
    expect(labels).toEqual([...PREMIUM_TABLE_CASES.map(({ text }) => text), '—']);
});

describe('AdminUsersComponent', () => {
    beforeEach(async () => {
        await setupComponentAsync();
    });

    it('should create', () => {
        expect(component).toBeTruthy();
    });

    it('should load users on init', () => {
        expect(usersService.getUsers).toHaveBeenCalledWith(FIRST_PAGE, PAGE_SIZE, null, {
            status: 'active',
            role: '',
            emailConfirmed: '',
            lastActiveFrom: '',
            lastActiveTo: '',
        });
        expect(component['users']()).toEqual(pagedUsers.items);
        expect(component['totalPages']()).toBe(SECOND_PAGE);
        expect(component['totalItems']()).toBe(USER_TOTAL_ITEMS);
        expect(component['isLoading']()).toBe(false);
    });

    it('exposes persistent names for the user filters', () => {
        const element = fixture.nativeElement as HTMLElement;
        const searchInput = element.querySelector<HTMLInputElement>('fd-ui-input input');
        const statusButton = element.querySelector<HTMLButtonElement>('button#admin-users-status');
        if (searchInput === null || statusButton === null) {
            throw new Error('Expected user filter controls to render.');
        }
        const searchLabels = searchInput.labels;
        if (searchLabels === null) {
            throw new Error('Expected user filter labels to render.');
        }

        expect(searchLabels.item(0).textContent).toContain('Search users');
        expect(statusButton.labels.item(0).textContent).toContain('User status');
    });

    it('should update status and reload', async () => {
        component['changeFilter']({ status: 'inactive' });
        await fixture.whenStable();

        expect(component['filters']().status).toBe('inactive');
        expect(component['filters']().page).toBe(FIRST_PAGE);
        expect(usersService.getUsers).toHaveBeenLastCalledWith(FIRST_PAGE, PAGE_SIZE, null, {
            status: 'inactive',
            role: '',
            emailConfirmed: '',
            lastActiveFrom: '',
            lastActiveTo: '',
        });
    });

    it('should change page only within valid bounds', async () => {
        component['goToPage'](SECOND_PAGE);
        await fixture.whenStable();
        expect(component['filters']().page).toBe(SECOND_PAGE);
        expect(usersService.getUsers).toHaveBeenLastCalledWith(SECOND_PAGE, PAGE_SIZE, null, {
            status: 'active',
            role: '',
            emailConfirmed: '',
            lastActiveFrom: '',
            lastActiveTo: '',
        });

        const callCount = usersService.getUsers.mock.calls.length;
        component['goToPage'](0);
        await fixture.whenStable();
        component['goToPage'](OUT_OF_RANGE_PAGE);
        await fixture.whenStable();
        expect(usersService.getUsers.mock.calls.length).toBe(callCount);
    });
});

it('applies only the final search text and reloads from page one', async () => {
    await setupComponentAsync();
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/?page=2&role=Support');
    await fixture.whenStable();
    component['changeTextFilter']('search', 'jo');
    component['changeTextFilter']('search', 'john');
    expect(usersService.getUsers).toHaveBeenCalledTimes(SECOND_PAGE);
    await vi.waitFor(() => {
        expect(router.parseUrl(router.url).queryParams).toMatchObject({ page: '1', search: 'john' });
    });
    await fixture.whenStable();

    expect(component['draftSearch']()).toBe('john');
    expect(component['filters']().page).toBe(FIRST_PAGE);
    expect(usersService.getUsers.mock.calls).toHaveLength(EXPECTED_ACTION_COUNT);
    expect(usersService.getUsers).toHaveBeenLastCalledWith(FIRST_PAGE, PAGE_SIZE, 'john', {
        status: 'active',
        role: 'Support',
        emailConfirmed: '',
        lastActiveFrom: '',
        lastActiveTo: '',
    });
});

it('discards a pending search when going back to an earlier filter state', async () => {
    await setupComponentAsync();
    const router = TestBed.inject(Router);
    router.setUpLocationChangeListener();
    await router.navigateByUrl('/?role=Support');
    await fixture.whenStable();
    fixture.detectChanges();
    const search = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('fd-ui-input input');
    if (search === null) {
        throw new Error('Expected the search filter.');
    }

    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
        search.value = 'pending search';
        search.dispatchEvent(new Event('input', { bubbles: true }));
        const back = firstValueFrom(router.events.pipe(filter(event => event instanceof NavigationEnd)));
        TestBed.inject(Location).back();
        await back;
        await vi.runAllTimersAsync();
        await fixture.whenStable();
        fixture.detectChanges();

        expect(search.value).toBe('');
        expect(router.url).toBe('/');
        expect(usersService.getUsers).toHaveBeenCalledTimes(EXPECTED_ACTION_COUNT);
        expect(usersService.getUsers).toHaveBeenLastCalledWith(FIRST_PAGE, PAGE_SIZE, null, expect.objectContaining({ role: '' }));
    } finally {
        vi.useRealTimers();
    }
});

describe('AdminUsersComponent activity', () => {
    beforeEach(async () => {
        await setupComponentAsync();
    });

    it('renders Russian activity labels and an explicit unknown value without a login fallback', async () => {
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('ru', ruCore);
        await firstValueFrom(translate.use('ru'));
        const first = pagedUsers.items[0];
        const items: AdminUser[] = [
            {
                ...first,
                createdOnUtc: adminUtcInstant('2026-01-02T23:40:00Z'),
                lastLoginAtUtc: adminUtcInstant('2026-01-02T23:50:00Z'),
                lastActiveAtUtc: null,
                isEmailConfirmed: false,
            },
            { ...first, id: adminId<'user'>('u2'), email: 'second@example.com' },
            { ...first, id: adminId<'user'>('u3'), email: null, username: null, roles: [], telegramUserId: TELEGRAM_ID },
            { ...first, id: adminId<'user'>('u4'), email: null },
        ];
        usersService.getUsers.mockReturnValueOnce(of({ ...pagedUsers, items }));
        component['loadUsers']();
        await fixture.whenStable();
        fixture.detectChanges();
        const element = fixture.nativeElement as HTMLElement;
        const headings = [...element.querySelectorAll('th')].map(cell => cell.textContent.trim());
        expect(headings).toEqual(
            expect.arrayContaining([expect.stringContaining('Последний вход'), expect.stringContaining('Был активен')]),
        );
        expect(headings).not.toContain('Email подтверждён');
        const rows = [...element.querySelectorAll('tbody tr')].map(row =>
            [...row.querySelectorAll('td')].map(cell => cell.textContent.trim()),
        );
        expect(rows[0]).toEqual(expect.arrayContaining([expect.stringContaining('23:50:00'), 'Нет данных']));
        expect(rows[0].at(-1)).toContain('23:40:00');
        expect(rows[2]).toEqual(expect.arrayContaining([`Telegram · ${TELEGRAM_ID}`, '-']));
        expect(rows[3][0]).toBe('—');
        const icons = [...element.querySelectorAll('tbody td fd-ui-icon[role="img"]')];
        expect(icons.map(icon => icon.getAttribute('aria-label'))).toEqual(['Email не подтверждён', 'Email подтверждён']);
        expect(element.textContent).toContain('Был активен с');
        expect(element.textContent).toContain('Был активен по');
        expect(element.textContent).toContain('Только кандидаты на письмо');
        expect(element.textContent).not.toContain('\uFFFD');
    });

    it('preserves the first activity filter from the URL when another filter changes and resets it when removed', async () => {
        const router = TestBed.inject(Router);
        await router.navigateByUrl('/?lastActiveFrom=2030-01-02&lastActiveFrom=2030-02-01&lastActiveTo=2030-01-03');
        await fixture.whenStable();
        expect(usersService.getUsers).toHaveBeenLastCalledWith(
            FIRST_PAGE,
            PAGE_SIZE,
            null,
            expect.objectContaining({
                lastActiveFrom: '2030-01-02',
                lastActiveTo: '2030-01-03',
            }),
        );
        component['changeFilter']({ emailConfirmed: 'true' });
        await fixture.whenStable();
        expect(router.url).toContain('lastActiveFrom=2030-01-02');
        expect(router.url).not.toContain('lastLogin');

        await router.navigateByUrl('/');
        await fixture.whenStable();
        expect(usersService.getUsers).toHaveBeenLastCalledWith(
            FIRST_PAGE,
            PAGE_SIZE,
            null,
            expect.objectContaining({ lastActiveFrom: '', lastActiveTo: '' }),
        );
    });
});

describe('AdminUsersComponent table settings', () => {
    beforeEach(async () => {
        await setupComponentAsync();
    });

    it('keeps the layout on cancellation and applies a confirmed local layout without refetching accounts', async () => {
        const initial = component['tablePreferences'].columns();
        dialogService.open.mockReturnValueOnce({ afterClosed: () => of(undefined) });
        component['openColumns']();
        await fixture.whenStable();
        expect(component['tablePreferences'].columns()).toBe(initial);

        const columns = initial.map(column => (column.id === 'roles' ? { ...column, visible: false } : column));
        dialogService.open.mockReturnValueOnce({ afterClosed: () => of(columns) });
        const initialLoads = usersService.getUsers.mock.calls.length;
        component['openColumns']();
        await fixture.whenStable();
        fixture.detectChanges();

        expect(dialogService.open).toHaveBeenLastCalledWith(FdUiTableColumnsDialogComponent, {
            size: 'sm',
            data: {
                title: ADMIN_USERS_TABLE.title,
                definitions: ADMIN_USERS_TABLE.columns,
                columns: initial,
                defaults: ADMIN_USERS_TABLE.defaults,
            },
        });
        expect(component['tablePreferences'].columns()).toEqual(columns);
        expect(usersService.getUsers).toHaveBeenCalledTimes(initialLoads);
        const root = fixture.nativeElement as HTMLElement;
        expect([...root.querySelectorAll('th')].some(cell => cell.textContent.includes('Roles'))).toBe(false);
    });

    it('closes the column settings when leaving Accounts', () => {
        const closed = new Subject<undefined>();
        const close = vi.fn();
        dialogService.open.mockReturnValueOnce({ afterClosed: () => closed.asObservable(), close });
        component['openColumns']();
        fixture.destroy();
        expect(close).toHaveBeenCalledOnce();
    });

    it('only saves sorting when navigation applies it to Accounts', async () => {
        const router = TestBed.inject(Router);
        vi.spyOn(router, 'navigate').mockResolvedValueOnce(false).mockResolvedValueOnce(true);
        await component['selectSortAsync']('email-desc');
        await component['selectSortAsync']('last-active-asc');
        expect(component['tablePreferences'].sort()).toBe('registered-desc');

        await component['selectSortAsync']('last-login-desc');
        await fixture.whenStable();
        expect(component['tablePreferences'].sort()).toBe('last-login-desc');
        expect(usersService.getUsers).toHaveBeenLastCalledWith(
            FIRST_PAGE,
            PAGE_SIZE,
            null,
            expect.objectContaining({ sort: 'last-login-desc' }),
        );
    });

    it('toggles email order from the column heading and keeps existing filters', async () => {
        const router = TestBed.inject(Router);
        await router.navigate([], { queryParams: { page: SECOND_PAGE, role: 'Support' } });
        const root = fixture.nativeElement as HTMLElement;
        for (const direction of ['ascending', 'descending']) {
            fixture.detectChanges();
            findControl(root, 'th:first-child button').click();
            await fixture.whenStable();
            fixture.detectChanges();
            expect(root.querySelector('th:first-child')?.getAttribute('aria-sort')).toBe(direction);
            expect(usersService.getUsers).toHaveBeenLastCalledWith(
                FIRST_PAGE,
                PAGE_SIZE,
                null,
                expect.objectContaining({ sort: direction === 'ascending' ? 'email-asc' : 'email-desc', role: 'Support' }),
            );
        }
    });
});

describe('AdminUsersComponent dialogs', () => {
    beforeEach(async () => {
        await setupComponentAsync();
    });

    it('keeps the current page and filters after cancelling account creation', async () => {
        const router = TestBed.inject(Router);
        await router.navigate([], { queryParams: { page: SECOND_PAGE, status: 'inactive' } });
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        const loadsBeforeDialog = usersService.getUsers.mock.calls.length;
        findControl(root, 'header fd-ui-button button').click();
        await fixture.whenStable();

        expect(dialogService.open).toHaveBeenCalledOnce();
        expect(usersService.getUsers).toHaveBeenCalledTimes(loadsBeforeDialog);
        expect(router.parseUrl(router.url).queryParams).toEqual({ page: '2', status: 'inactive' });
    });

    it.each([FIRST_PAGE, SECOND_PAGE])('reloads page one with applied filters after account creation from page %s', async page => {
        const router = TestBed.inject(Router);
        await router.navigate([], { queryParams: { page, status: 'inactive', role: 'Support' } });
        await fixture.whenStable();
        component['draftRole'].set('Admin');
        const close$ = new Subject<boolean>();
        dialogService.open.mockReturnValue({
            afterClosed: () => close$.asObservable(),
        });

        usersService.getUsers.mockClear();
        (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('header fd-ui-button button')?.click();
        close$.next(true);
        close$.complete();
        await fixture.whenStable();

        expect(dialogService.open).toHaveBeenCalled();
        expect(router.parseUrl(router.url).queryParams).toEqual({ page: '1', status: 'inactive', role: 'Support' });
        expect(usersService.getUsers).toHaveBeenCalledExactlyOnceWith(
            FIRST_PAGE,
            PAGE_SIZE,
            null,
            expect.objectContaining({ status: 'inactive', role: 'Support' }),
        );
    });

    it('closes an open create dialog when leaving the page and ignores a late result', () => {
        const closed = new Subject<boolean>();
        const close = vi.fn();
        dialogService.open.mockReturnValue({ afterClosed: () => closed.asObservable(), close });
        component['openCreate']();
        const loadsBeforeLeaving = usersService.getUsers.mock.calls.length;

        fixture.destroy();
        closed.next(true);
        closed.complete();

        expect(close).toHaveBeenCalledOnce();
        expect(usersService.getUsers).toHaveBeenCalledTimes(loadsBeforeLeaving);
    });

    it('releases the page cleanup after the create dialog has already closed', async () => {
        const closed = new Subject<boolean>();
        const close = vi.fn();
        dialogService.open.mockReturnValue({ afterClosed: () => closed.asObservable(), close });
        component['openCreate']();

        closed.next(true);
        closed.complete();
        await fixture.whenStable();
        fixture.destroy();

        expect(usersService.getUsers).toHaveBeenCalledTimes(SECOND_PAGE);
        expect(close).not.toHaveBeenCalled();
    });

    it('navigates row click and keyboard activation to the user page with list filters', () => {
        const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        const row = (fixture.nativeElement as HTMLElement).querySelector<HTMLTableRowElement>('tbody .users-table__row');
        if (row === null) {
            throw new Error('Expected an account row');
        }
        expect(row.querySelector('a')).toBeNull();
        row.click();
        row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        row.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
        expect(navigate).toHaveBeenCalledTimes(EXPECTED_ACTION_COUNT);
        expect(navigate).toHaveBeenLastCalledWith(['/users', 'u1'], { queryParamsHandling: 'preserve' });
        expect(dialogService.open).not.toHaveBeenCalled();
    });
});

it('applies the expired-trial filter alongside diary candidates and preserves the latter when cleared', async () => {
    await setupComponentAsync();
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/?feedbackCandidatesOnly=true&role=Support');
    await fixture.whenStable();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const checkbox = [...root.querySelectorAll<HTMLInputElement>('fd-ui-checkbox input')].find(
        input => input.labels?.item(0).textContent.includes('ADMIN_USER.EXPIRED_TRIAL_WITHOUT_SUBSCRIPTION_ONLY') === true,
    );
    expect(checkbox).toBeDefined();
    checkbox?.click();
    await fixture.whenStable();
    expect(router.parseUrl(router.url).queryParams).toMatchObject({
        feedbackCandidatesOnly: 'true',
        expiredTrialWithoutSubscriptionOnly: 'true',
    });
    expect(usersService.getUsers).toHaveBeenLastCalledWith(
        FIRST_PAGE,
        PAGE_SIZE,
        null,
        expect.objectContaining({ feedbackCandidatesOnly: 'true', expiredTrialWithoutSubscriptionOnly: 'true' }),
    );

    checkbox?.click();
    await fixture.whenStable();
    expect(router.url).not.toContain('expiredTrialWithoutSubscriptionOnly');
    expect(router.parseUrl(router.url).queryParams).toMatchObject({ feedbackCandidatesOnly: 'true', role: 'Support' });
});

describe('Admin users feedback candidates', () => {
    beforeEach(async () => {
        await setupComponentAsync();
    });
    it('applies and clears the feedback candidates filter, preserving the remaining URL filters', async () => {
        const router = TestBed.inject(Router);
        await router.navigate([], { queryParams: { page: SECOND_PAGE, role: 'Support' } });
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        const checkbox = root.querySelector<HTMLInputElement>('fd-ui-checkbox input');
        if (checkbox === null) {
            throw new Error('Expected the feedback candidates filter.');
        }
        expect(checkbox.labels).toHaveLength(1);
        expect(checkbox.labels?.item(0).textContent).toContain('ADMIN_USER.FEEDBACK_CANDIDATES_ONLY');
        expect(checkbox.checked).toBe(false);
        checkbox.click();
        await fixture.whenStable();

        expect(router.parseUrl(router.url).queryParams).toMatchObject({ page: '1', role: 'Support', feedbackCandidatesOnly: 'true' });
        expect(usersService.getUsers).toHaveBeenLastCalledWith(
            FIRST_PAGE,
            PAGE_SIZE,
            null,
            expect.objectContaining({ role: 'Support', feedbackCandidatesOnly: 'true' }),
        );

        checkbox.click();
        await fixture.whenStable();

        expect(router.url).not.toContain('feedbackCandidatesOnly');
        expect(usersService.getUsers).toHaveBeenLastCalledWith(FIRST_PAGE, PAGE_SIZE, null, {
            status: 'active',
            role: 'Support',
            emailConfirmed: '',
            lastActiveFrom: '',
            lastActiveTo: '',
        });

        await router.navigateByUrl('/?feedbackCandidatesOnly=true&role=Support');
        await fixture.whenStable();
        fixture.detectChanges();
        expect(checkbox.checked).toBe(true);
        expect(usersService.getUsers).toHaveBeenLastCalledWith(
            FIRST_PAGE,
            PAGE_SIZE,
            null,
            expect.objectContaining({ role: 'Support', feedbackCandidatesOnly: 'true' }),
        );
    });
});

describe('Admin users filters and pagination', () => {
    beforeEach(async () => {
        await setupComponentAsync();
    });

    it('applies role and confirmation changes while clearing both activity filters and returning to page one', async () => {
        stubScrollIntoView();
        const router = TestBed.inject(Router);
        await router.navigate([], {
            queryParams: { page: SECOND_PAGE, lastActiveFrom: '2026-01-02', lastActiveTo: '2026-01-03' },
        });
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        const roleLabel = [...root.querySelectorAll<HTMLLabelElement>('fd-ui-input label')].find(
            label => label.textContent.trim() === 'ADMIN_USER.ROLES',
        );
        const role = roleLabel?.control;
        if (!(role instanceof HTMLInputElement)) {
            throw new Error('Expected the Roles input.');
        }
        role.value = 'Support';
        role.dispatchEvent(new Event('input', { bubbles: true }));
        findControl(root, 'button#admin-users-email-confirmed').click();
        fixture.detectChanges();
        findControl(TestBed.inject(DOCUMENT), '[role="option"]:has(span[title="ADMIN_USER.NO"])').click();
        fixture.detectChanges();
        for (const clearButton of root.querySelectorAll<HTMLButtonElement>('fd-ui-date-input button[aria-label^="COMMON.CLEAR:"]')) {
            clearButton.click();
        }
        expect(usersService.getUsers).toHaveBeenLastCalledWith(
            SECOND_PAGE,
            PAGE_SIZE,
            null,
            expect.objectContaining({ role: '', lastActiveFrom: '2026-01-02', lastActiveTo: '2026-01-03' }),
        );
        await vi.waitFor(() => {
            expect(router.parseUrl(router.url).queryParams).toMatchObject({ role: 'Support' });
        });
        await fixture.whenStable();

        expect(router.parseUrl(router.url).queryParams).toEqual({ page: '1', role: 'Support', emailConfirmed: 'false' });
        expect(usersService.getUsers).toHaveBeenLastCalledWith(FIRST_PAGE, PAGE_SIZE, null, {
            status: 'active',
            role: 'Support',
            emailConfirmed: 'false',
            lastActiveFrom: '',
            lastActiveTo: '',
        });
    });

    it('clears the table for an invalid period and reloads when the period is restored', async () => {
        const router = TestBed.inject(Router);
        const root = fixture.nativeElement as HTMLElement;
        expect(root.querySelector('.summary')?.textContent).toContain('Total users: 21');

        await router.navigate([], { queryParams: { period: 'custom', from: '2026-01-03', to: '2026-01-02' } });
        fixture.detectChanges();
        expect(usersService.getUsers).toHaveBeenCalledOnce();
        expect(root.querySelector('.summary')?.textContent).toContain('Total users: 0');
        expect(root.querySelector('tbody')?.textContent).toContain('No users found.');
        expect(root.querySelector('fd-ui-pagination nav')).toBeNull();
        expect(root.querySelector('fd-admin-load-error')).toBeNull();

        await router.navigate([], { queryParams: { period: 'all' } });
        fixture.detectChanges();
        expect(usersService.getUsers).toHaveBeenCalledTimes(SECOND_PAGE);
        expect(root.querySelector('tbody')?.textContent).toContain(pagedUsers.items[0].email);
    });
});

it('applies a custom registration period automatically when both dates are selected', async () => {
    await setupComponentAsync();
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/?page=2&status=inactive');
    await fixture.whenStable();
    fixture.detectChanges();
    const period = fixture.debugElement.query(By.css('fd-admin-period'));
    period.query(By.directive(FdUiSelectComponent)).injector.get(FdUiSelectComponent).value.set('custom');
    fixture.detectChanges();
    const [start, end] = period.queryAll(By.directive(FdUiDateInputComponent)).map(field => field.injector.get(FdUiDateInputComponent));

    start.value.set('2026-01-02');
    await fixture.whenStable();
    expect(router.parseUrl(router.url).queryParams).toEqual({ page: '2', status: 'inactive' });
    expect(usersService.getUsers).toHaveBeenCalledTimes(SECOND_PAGE);
    end.value.set('2026-01-03');
    await fixture.whenStable();

    expect(router.parseUrl(router.url).queryParams).toEqual({
        status: 'inactive',
        period: 'custom',
        from: '2026-01-02',
        to: '2026-01-03',
    });
    expect(usersService.getUsers).toHaveBeenLastCalledWith(
        FIRST_PAGE,
        PAGE_SIZE,
        null,
        expect.objectContaining({ status: 'inactive', from: '2026-01-02', to: '2026-01-03' }),
    );
});

it('retries the applied role while keeping the edited role available', async () => {
    await setupComponentAsync();
    const router = TestBed.inject(Router);
    usersService.getUsers.mockReturnValueOnce(throwError(() => new Error('Unavailable')));
    await router.navigateByUrl('/?role=Support');
    await fixture.whenStable();
    fixture.detectChanges();

    component['draftRole'].set('Admin');
    findControl(fixture.nativeElement as HTMLElement, 'fd-admin-load-error button').click();
    await fixture.whenStable();

    expect(usersService.getUsers).toHaveBeenLastCalledWith(FIRST_PAGE, PAGE_SIZE, null, expect.objectContaining({ role: 'Support' }));
    expect(router.url).toBe('/?role=Support');
    expect(component['draftRole']()).toBe('Admin');
});

it('restores the first active page when the status select model is cleared', async () => {
    await setupComponentAsync();
    const router = TestBed.inject(Router);
    await router.navigate([], { queryParams: { page: SECOND_PAGE, status: 'inactive', role: 'Support' } });
    fixture.detectChanges();
    const select = fixture.debugElement.query(By.css('fd-ui-select:has(button#admin-users-status)')).injector.get(FdUiSelectComponent);
    expect(select.value()).toBe('inactive');

    select.value.set(null);
    await fixture.whenStable();
    fixture.detectChanges();

    expect(select.value()).toBe('active');
    expect(router.parseUrl(router.url).queryParams).toEqual({ page: '1', status: 'active', role: 'Support' });
    expect(usersService.getUsers).toHaveBeenLastCalledWith(
        FIRST_PAGE,
        PAGE_SIZE,
        null,
        expect.objectContaining({ status: 'active', role: 'Support' }),
    );
});

function findControl(root: ParentNode, selector: string): HTMLButtonElement {
    const control = root.querySelector<HTMLButtonElement>(selector);
    if (control === null) {
        throw new Error(`Expected control matching ${selector}.`);
    }
    return control;
}

async function setupComponentAsync(): Promise<void> {
    usersService = {
        getUsers: vi.fn(),
    };
    dialogService = { open: vi.fn() };

    usersService.getUsers.mockReturnValue(of(pagedUsers));
    dialogService.open.mockReturnValue({
        afterClosed: () => of(false),
    });

    await TestBed.configureTestingModule({
        providers: [
            provideRouter(
                [{ path: '', component: AdminUsersComponent }],
                withComponentInputBinding({ unmatchedInputBehavior: 'undefinedIfStale' }),
            ),
            provideTranslateTesting(),
            { provide: AdminUsersFacade, useValue: usersService },
            { provide: AdminAuthService, useValue: { getUserId: (): null => null } },
            { provide: FdUiDialogService, useValue: dialogService },
        ],
    }).compileComponents();

    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', { ADMIN_USER: { LIST: enCore.ADMIN_USER.LIST } });
    await firstValueFrom(translate.use('en'));
    const harness = await RouterTestingHarness.create();
    component = await harness.navigateByUrl('/', AdminUsersComponent);
    fixture = harness.fixture;
    await fixture.whenStable();
    fixture.detectChanges();
}
