import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { NavigationEnd, provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDateInputComponent, FdUiTableColumnsDialogComponent } from 'fd-ui-kit';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiSelectComponent } from 'fd-ui-kit/select/fd-ui-select';
import { filter, firstValueFrom, of, Subject, throwError } from 'rxjs';
import { assert, beforeEach, describe, expect, it, vi } from 'vitest';

import enCore from '../../../../../../../assets/i18n/en/core.json';
import ruCore from '../../../../../../../assets/i18n/ru/core.json';
import { requiredItem } from '../../../../../../../src/testing/required-item';
import { provideTranslateTesting } from '../../../../../../../src/testing/translate-testing.module';
import { adminId, adminUtcInstant } from '../../../shared/models/semantics/admin-meaning';
import { AdminAuthService } from '../../admin-auth/contracts/admin-session';
import { AdminUsersFiltersDialogComponent } from '../dialogs/admin-users-filters-dialog';
import { AdminUsersFacade } from '../lib/admin-users.facade';
import type { AdminUser, AdminUserPremiumAccess, PagedResponse } from '../models/admin-user.models';
import { type AdminUsersAdvancedFilters, DEFAULT_ADMIN_USERS_FILTERS } from '../models/admin-users-filters';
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
            firstName: 'Alex',
            lastName: 'Example',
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
    { access: { hasTrialAccess: true }, text: 'Active' },
    { access: { hasTrialEnded: true }, text: 'Ended' },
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
    const cells = [...element.querySelectorAll<HTMLTableRowElement>('tbody tr')].map(row => row.cells.item(column));
    const labels = cells.map(cell => cell?.querySelector('fd-ui-status-badge')?.getAttribute('title') ?? cell?.textContent.trim());
    expect(labels).toEqual([...PREMIUM_TABLE_CASES.map(({ text }) => text), '—']);
    expect(cells.map(cell => cell?.querySelector('fd-ui-status-badge')?.textContent.trim())).toEqual([
        'Premium',
        'Premium',
        'Premium',
        'Premium',
        'Premium',
        'Trial',
        'Trial ended',
        'Trial',
        'Trial ended',
        'No premium',
        undefined,
        undefined,
    ]);
    expect(cells[0]?.textContent).toContain('Until Mar 14, 2030');
});

describe('AdminUsersComponent', () => {
    beforeEach(async () => {
        await setupComponentAsync();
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
        if (searchInput === null) {
            throw new Error('Expected user filter controls to render.');
        }
        const searchLabels = searchInput.labels;
        if (searchLabels === null) {
            throw new Error('Expected user filter labels to render.');
        }

        expect(searchLabels.item(0).textContent).toContain('Search users');
        expect(findControl(element, '.admin-users__toolbar fd-ui-button button').textContent).toContain('Filters');
    });

    it('should update status and reload', async () => {
        await applyAdvancedFiltersAsync({ status: 'inactive' });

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
        expect(usersService.getUsers.mock.calls).toHaveLength(callCount);
    });
});

it('applies only the final search text and reloads from page one', async () => {
    await setupComponentAsync();
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/?page=2&role=Support');
    await fixture.whenStable();
    component['changeTextFilter']('jo');
    component['changeTextFilter']('john');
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

it('keeps applying filters after a rejected navigation and preserves the previous URL filters', async () => {
    await setupComponentAsync();
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/?page=2&role=Support&search=alex');
    await fixture.whenStable();
    const navigate = vi.spyOn(router, 'navigate').mockRejectedValueOnce(new Error('Navigation failed'));
    await applyAdvancedFiltersAsync({ status: 'inactive' });
    expect(navigate).toHaveBeenCalledOnce();
    expect(component['filters']()).toMatchObject({ page: SECOND_PAGE, role: 'Support', status: 'active', search: 'alex' });

    await applyAdvancedFiltersAsync({ emailConfirmed: 'true' });
    expect(navigate).toHaveBeenCalledTimes(2);
    await requiredItem(navigate.mock.results, 1).value;
    expect(router.parseUrl(router.url).queryParams).toEqual({ page: '1', role: 'Support', search: 'alex', emailConfirmed: 'true' });
});

it('restores the applied search after a rejected navigation and accepts another search', async () => {
    await setupComponentAsync();
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/?search=alex');
    await fixture.whenStable();
    const navigate = vi.spyOn(router, 'navigate').mockRejectedValueOnce(new Error('Navigation failed'));
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
        component['changeTextFilter']('failed');
        await vi.runAllTimersAsync();
        expect(navigate).toHaveBeenCalledOnce();
        expect(component['draftSearch']()).toBe('alex');
        component['changeTextFilter']('valid');
        await vi.runAllTimersAsync();
        await fixture.whenStable();
        expect(router.parseUrl(router.url).queryParams).toEqual({ page: '1', search: 'valid' });
    } finally {
        vi.useRealTimers();
    }
});

it('does not overwrite newer input when an older search fails', async () => {
    await setupComponentAsync();
    const router = TestBed.inject(Router);
    const pending = new Subject<boolean>();
    const navigate = vi.spyOn(router, 'navigate').mockReturnValueOnce(firstValueFrom(pending));
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
        component['changeTextFilter']('pending');
        await vi.runAllTimersAsync();
        expect(navigate).toHaveBeenCalledOnce();
        component['changeTextFilter']('newer');
        pending.error(new Error('Navigation failed'));
        await vi.runAllTimersAsync();
        await fixture.whenStable();
        expect(component['draftSearch']()).toBe('newer');
        expect(router.parseUrl(router.url).queryParams).toEqual({ page: '1', search: 'newer' });
    } finally {
        vi.useRealTimers();
    }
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
        const first = requiredItem(pagedUsers.items, 0);
        const items: AdminUser[] = [
            {
                ...first,
                createdOnUtc: adminUtcInstant('2026-01-02T23:40:00Z'),
                lastLoginAtUtc: adminUtcInstant('2026-01-02T23:50:00Z'),
                lastActiveAtUtc: null,
                isEmailConfirmed: false,
            },
            { ...first, id: adminId<'user'>('u2'), email: 'second@example.com' },
            { ...first, id: adminId<'user'>('u3'), email: null, firstName: null, lastName: null, roles: [], telegramUserId: TELEGRAM_ID },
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
        expect(requiredItem(rows, 0).at(-1)).toContain('23:40:00');
        const contacts = [...element.querySelectorAll('tbody .account-cell__contact')].map(cell => cell.textContent.trim());
        expect(contacts).toEqual([first.email, 'second@example.com', `Telegram · ${TELEGRAM_ID}`, '—']);
        expect(element.querySelector('.account-cell__name')?.textContent).toBe('Alex Example');
        const icons = [...element.querySelectorAll('tbody td fd-ui-icon[role="img"]')];
        expect(icons.map(icon => icon.getAttribute('aria-label'))).toEqual([
            'Email не подтверждён',
            'Email подтверждён',
            'Email не указан',
            'Email не указан',
        ]);
        expect(element.textContent).toContain('Время в UTC');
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
        await applyAdvancedFiltersAsync({ emailConfirmed: 'true' });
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

it('clears one applied chip without removing other filters', async () => {
    await setupComponentAsync();
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/?feedbackCandidatesOnly=true&role=Support');
    await fixture.whenStable();

    await applyAdvancedFiltersAsync({ expiredTrialWithoutSubscriptionOnly: true });
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const expiredChip = findControl(root, '.admin-users__chips button[aria-label*="Expired trial"]');
    expect(expiredChip.textContent).toContain('Expired trial');
    expect(router.parseUrl(router.url).queryParams).toMatchObject({
        feedbackCandidatesOnly: 'true',
        expiredTrialWithoutSubscriptionOnly: 'true',
    });

    expiredChip.click();
    await fixture.whenStable();
    expect(router.url).not.toContain('expiredTrialWithoutSubscriptionOnly');
    expect(router.parseUrl(router.url).queryParams).toMatchObject({ feedbackCandidatesOnly: 'true', role: 'Support' });
});

it('clears advanced filters while keeping and applying search and registration filters', async () => {
    await setupComponentAsync();
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/?page=2&search=alex&period=30d&role=Support&status=inactive&feedbackCandidatesOnly=true');
    await fixture.whenStable();
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    findControl(root, '.admin-users__chips > fd-ui-button:last-child button').click();
    await fixture.whenStable();

    expect(router.parseUrl(router.url).queryParams).toEqual({ page: '1', search: 'alex', period: '30d', status: 'active' });
    expect(usersService.getUsers).toHaveBeenLastCalledWith(
        FIRST_PAGE,
        PAGE_SIZE,
        'alex',
        expect.objectContaining({ status: 'active', role: '' }),
    );
});

it('keeps the page when the filter dialog is dismissed or submitted without changes', async () => {
    await setupComponentAsync();
    const router = TestBed.inject(Router);
    const url = '/?page=2&role=Support';
    await router.navigateByUrl(url);
    await fixture.whenStable();
    dialogService.open.mockReturnValueOnce({ afterClosed: () => of(undefined) });
    component['openFilters']();
    await fixture.whenStable();

    expect(dialogService.open).toHaveBeenLastCalledWith(AdminUsersFiltersDialogComponent, {
        size: 'md',
        data: { ...DEFAULT_ADMIN_USERS_FILTERS, role: 'Support' },
    });
    await applyAdvancedFiltersAsync({});
    expect(router.url).toBe(url);
    expect(usersService.getUsers).toHaveBeenCalledTimes(SECOND_PAGE);
});

it('closes the filters dialog when leaving the list', async () => {
    await setupComponentAsync();
    const close = vi.fn();
    dialogService.open.mockReturnValueOnce({ afterClosed: () => new Subject<undefined>(), close });
    component['openFilters']();
    fixture.destroy();
    expect(close).toHaveBeenCalledOnce();
});

describe('Admin users filters and pagination', () => {
    beforeEach(async () => {
        await setupComponentAsync();
    });

    it('applies role and confirmation changes together and clears both activity bounds on page one', async () => {
        const router = TestBed.inject(Router);
        await router.navigateByUrl('/?page=2&lastActiveFrom=2026-01-02&lastActiveTo=2026-01-03');
        await fixture.whenStable();

        await applyAdvancedFiltersAsync({ role: 'Support', emailConfirmed: 'false', lastActiveFrom: '', lastActiveTo: '' });
        expect(router.parseUrl(router.url).queryParams).toEqual({ page: '1', role: 'Support', emailConfirmed: 'false' });
        expect(usersService.getUsers).toHaveBeenLastCalledWith(FIRST_PAGE, PAGE_SIZE, null, {
            status: 'active',
            role: 'Support',
            emailConfirmed: 'false',
            lastActiveFrom: '',
            lastActiveTo: '',
        });
    });

    it('replaces the previous count and pagination while a filtered result is pending', async () => {
        const router = TestBed.inject(Router);
        const root = fixture.nativeElement as HTMLElement;
        const pending = new Subject<PagedResponse<AdminUser>>();
        usersService.getUsers.mockReturnValueOnce(pending);

        const table = root.querySelector('fd-admin-users-table.fd-ui-card-surface');
        expect(table).toBeInstanceOf(HTMLElement);
        expect(root.querySelector('.summary')?.textContent).toContain('Accounts found: 21');
        expect(root.querySelector('fd-ui-pagination nav')).not.toBeNull();

        await router.navigateByUrl('/?period=7d');
        fixture.detectChanges();

        expect(root.querySelector('.summary[role="status"]')?.textContent).toContain('Loading accounts…');
        expect(root.querySelector('.admin-users__chips')?.textContent).toContain('Account status: Active');
        expect(root.querySelector('.users-table-scroll[inert] tbody')?.textContent).toContain(requiredItem(pagedUsers.items, 0).email);
        expect(root.querySelector('fd-ui-pagination')).toBeNull();

        pending.next({ ...pagedUsers, totalItems: 1, totalPages: 1 });
        pending.complete();
        await fixture.whenStable();
        fixture.detectChanges();

        expect(root.querySelector('.summary')?.textContent).toContain('Accounts found: 1');
        expect(root.querySelector('fd-admin-users-table.fd-ui-card-surface')).toBe(table);
        expect(root.querySelector('.users-table-scroll[inert]')).toBeNull();
    });

    it('clears the table for an invalid period and reloads when the period is restored', async () => {
        const router = TestBed.inject(Router);
        const root = fixture.nativeElement as HTMLElement;
        expect(root.querySelector('.summary')?.textContent).toContain('Accounts found: 21');

        await router.navigate([], { queryParams: { period: 'custom', from: '2026-01-03', to: '2026-01-02' } });
        fixture.detectChanges();
        expect(usersService.getUsers).toHaveBeenCalledOnce();
        expect(root.querySelector('.summary')?.textContent).toContain('Accounts found: 0');
        expect(root.querySelector('tbody')?.textContent).toContain('No users found.');
        expect(root.querySelector('fd-ui-pagination nav')).toBeNull();
        expect(root.querySelector('fd-admin-load-error')).toBeNull();

        await router.navigate([], { queryParams: { period: 'all' } });
        fixture.detectChanges();
        expect(usersService.getUsers).toHaveBeenCalledTimes(SECOND_PAGE);
        expect(root.querySelector('tbody')?.textContent).toContain(requiredItem(pagedUsers.items, 0).email);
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
    assert.isDefined(start);
    assert.isDefined(end);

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

it('retries the applied role after a list error', async () => {
    await setupComponentAsync();
    const router = TestBed.inject(Router);
    usersService.getUsers.mockReturnValueOnce(throwError(() => new Error('Unavailable')));
    await router.navigateByUrl('/?role=Support');
    await fixture.whenStable();
    fixture.detectChanges();

    findControl(fixture.nativeElement as HTMLElement, 'fd-admin-load-error button').click();
    await fixture.whenStable();

    expect(usersService.getUsers).toHaveBeenLastCalledWith(FIRST_PAGE, PAGE_SIZE, null, expect.objectContaining({ role: 'Support' }));
    expect(router.url).toBe('/?role=Support');
});

async function applyAdvancedFiltersAsync(overrides: Partial<AdminUsersAdvancedFilters>): Promise<void> {
    const { page: _page, search: _search, ...filters } = component['filters']();
    dialogService.open.mockReturnValueOnce({ afterClosed: () => of({ ...filters, ...overrides }) });
    component['openFilters']();
    await fixture.whenStable();
}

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
    translate.setTranslation('en', enCore);
    await firstValueFrom(translate.use('en'));
    const harness = await RouterTestingHarness.create();
    component = await harness.navigateByUrl('/', AdminUsersComponent);
    fixture = harness.fixture;
    await fixture.whenStable();
    fixture.detectChanges();
}
