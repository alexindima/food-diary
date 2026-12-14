import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, linkedSignal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, convertToParamMap, NavigationStart, Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent, FdUiIconComponent } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { fdUiCoerceInputTextValue, FdUiInputComponent, type FdUiInputValue } from 'fd-ui-kit/input/fd-ui-input';
import { concatMap, filter, finalize, map, merge, Subject, switchMap, takeUntil, tap, timer } from 'rxjs';

import { connectAdminDevelopmentScreen } from '../../../shared/development/admin-development-screen';
import { AdminLoadErrorComponent } from '../../../shared/feedback/admin-load-error';
import { adminRouteInputsMatch, navigateToAdminPage, restoreAdminPage } from '../../../shared/period/admin-pagination';
import { adminPeriod } from '../../../shared/period/admin-period';
import { AdminPeriodControlComponent } from '../../../shared/period/admin-period-control';
import { adminPage, adminQueryValue, firstAdminQueryValue } from '../../../shared/period/admin-query';
import { applyAdminTableSortAsync, createAdminTableColumnsDialog } from '../../../shared/table/admin-table';
import { createAdminTablePreferences } from '../../../shared/table/admin-table-preferences';
import { AdminAuthService } from '../../admin-auth/contracts/admin-session';
import { AdminUserCreateDialogComponent } from '../dialogs/admin-user-create-dialog';
import { AdminUsersFiltersDialogComponent } from '../dialogs/admin-users-filters-dialog';
import { AdminUsersFacade } from '../lib/admin-users.facade';
import type { AdminUser, PagedResponse } from '../models/admin-user.models';
import {
    ADMIN_USERS_STATUS_LABELS,
    type AdminUsersAdvancedFilters,
    adminUsersAdvancedQuery,
    adminUsersFilterChips,
    type AdminUsersFilterKey,
    adminUserStatus,
    DEFAULT_ADMIN_USERS_FILTERS,
} from '../models/admin-users-filters';
import { ADMIN_USERS_TABLE, type AdminUsersSort, DEFAULT_ADMIN_USERS_SORT, parseAdminUsersSort } from '../models/admin-users-table.models';
import { AdminUsersTableComponent } from './admin-users-table';

const ADMIN_USERS_PAGE_SIZE = 20;
const TEXT_FILTER_DELAY_MS = 300;

type UserListFilters = AdminUsersAdvancedFilters & { page: number; search: string };

type UserListRequest = { page: number; search: string | null; filters: Record<string, string> };
type FilterChange = Partial<Record<keyof Omit<UserListFilters, 'page'>, string | null>>;

@Component({
    selector: 'fd-admin-users',
    imports: [
        FdUiCardComponent,
        FdUiIconComponent,
        AdminLoadErrorComponent,
        AdminPeriodControlComponent,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiInputComponent,
        AdminUsersTableComponent,
    ],
    templateUrl: './admin-users.html',
    styleUrl: './admin-users.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminUsersComponent {
    private readonly usersService = inject(AdminUsersFacade);
    private readonly dialogService = inject(FdUiDialogService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly route = inject(ActivatedRoute);
    private readonly router = inject(Router);
    private readonly auth = inject(AdminAuthService);
    protected readonly tablePreferences = createAdminTablePreferences(ADMIN_USERS_TABLE, () => this.auth.getUserId());
    protected readonly openColumns = createAdminTableColumnsDialog(ADMIN_USERS_TABLE, this.tablePreferences);
    public readonly page = input(undefined, { transform: firstAdminQueryValue });
    public readonly search = input(undefined, { transform: firstAdminQueryValue });
    public readonly status = input(undefined, { transform: firstAdminQueryValue });
    public readonly role = input(undefined, { transform: firstAdminQueryValue });
    public readonly emailConfirmed = input(undefined, { transform: firstAdminQueryValue });
    public readonly lastActiveFrom = input(undefined, { transform: firstAdminQueryValue });
    public readonly lastActiveTo = input(undefined, { transform: firstAdminQueryValue });
    public readonly feedbackCandidatesOnly = input(undefined, { transform: firstAdminQueryValue });
    public readonly expiredTrialWithoutSubscriptionOnly = input(undefined, { transform: firstAdminQueryValue });
    public readonly period = input(undefined, { transform: firstAdminQueryValue });
    public readonly from = input(undefined, { transform: firstAdminQueryValue });
    public readonly to = input(undefined, { transform: firstAdminQueryValue });
    public readonly sort = input(undefined, { transform: firstAdminQueryValue });

    protected readonly selectedSort = computed(() => parseAdminUsersSort(this.sort()) ?? this.tablePreferences.sort());

    private readonly feedbackQueryFilters = computed(() => ({
        feedbackCandidatesOnly: this.feedbackCandidatesOnly() ?? null,
        expiredTrialWithoutSubscriptionOnly: this.expiredTrialWithoutSubscriptionOnly() ?? null,
    }));
    private readonly queryFilters = computed(() => ({
        page: this.page() ?? null,
        search: this.search() ?? null,
        status: this.status() ?? null,
        role: this.role() ?? null,
        emailConfirmed: this.emailConfirmed() ?? null,
        lastActiveFrom: this.lastActiveFrom() ?? null,
        lastActiveTo: this.lastActiveTo() ?? null,
        ...this.feedbackQueryFilters(),
        sort: this.sort() ?? null,
    }));
    private readonly periodInputs = computed(() => ({ period: this.period() ?? null, from: this.from() ?? null, to: this.to() ?? null }));
    private readonly registrationPeriod = computed(() => adminPeriod(convertToParamMap(this.periodInputs())));
    protected readonly filters = computed((): UserListFilters => {
        const query = this.queryFilters();
        return {
            page: adminPage(query.page),
            search: query.search ?? '',
            status: adminUserStatus(query.status),
            role: query.role ?? '',
            emailConfirmed: query.emailConfirmed ?? '',
            lastActiveFrom: query.lastActiveFrom ?? '',
            lastActiveTo: query.lastActiveTo ?? '',
            feedbackCandidatesOnly: query.feedbackCandidatesOnly === 'true',
            expiredTrialWithoutSubscriptionOnly: query.expiredTrialWithoutSubscriptionOnly === 'true',
        };
    });
    private readonly request = linkedSignal(() => this.buildRequest());
    private readonly usersResource = rxResource({
        params: this.request,
        stream: ({ params }) =>
            this.usersService.getUsers(params.page, this.limit, params.search, params.filters).pipe(
                map(response => {
                    if (
                        this.request() !== params ||
                        !adminRouteInputsMatch(this.route, { ...this.queryFilters(), ...this.periodInputs() })
                    ) {
                        return null;
                    }
                    const correctingPage = restoreAdminPage(this.router, this.route, params.page, {
                        totalItems: response.totalItems,
                        pageSize: this.limit,
                    });
                    return correctingPage ? null : response;
                }),
            ),
    });
    private readonly pageResult = computed(() => (this.usersResource.hasValue() ? this.usersResource.value() : null));
    protected readonly loadFailed = computed(() => this.usersResource.error() !== undefined);
    protected readonly isLoading = computed(
        () => this.usersResource.isLoading() || (this.usersResource.hasValue() && this.pageResult() === null),
    );
    private readonly retainedPage = linkedSignal({
        source: () => ({ result: this.pageResult(), loading: this.isLoading() }),
        computation: ({ result, loading }, previous): PagedResponse<AdminUser> | null =>
            result ?? (loading ? (previous?.value ?? null) : null),
    });
    protected readonly users = computed(() => this.retainedPage()?.items ?? []);
    protected readonly totalPages = computed(() => this.retainedPage()?.totalPages ?? 1);
    protected readonly totalItems = computed(() => this.retainedPage()?.totalItems ?? 0);
    protected readonly hasResults = computed(() => this.retainedPage() !== null);
    protected readonly draftSearch = linkedSignal(() => this.search() ?? '');
    protected readonly activeChips = computed(() => adminUsersFilterChips(this.filters()));
    protected readonly defaultStatusLabel = computed(() =>
        this.filters().status === DEFAULT_ADMIN_USERS_FILTERS.status ? ADMIN_USERS_STATUS_LABELS.active : null,
    );
    protected readonly limit = ADMIN_USERS_PAGE_SIZE;
    private readonly filterChanges = new Subject<FilterChange>();
    private readonly textFilterChanges = new Subject<void>();

    public constructor() {
        const historyNavigation = this.router.events.pipe(
            filter(event => event instanceof NavigationStart && event.navigationTrigger === 'popstate'),
            tap(() => {
                this.draftSearch.set(this.filters().search);
            }),
        );
        const debouncedTextChanges = this.textFilterChanges.pipe(
            switchMap(() => timer(TEXT_FILTER_DELAY_MS).pipe(takeUntil(historyNavigation))),
            map(() => ({
                search: adminQueryValue(this.draftSearch()),
            })),
        );
        merge(this.filterChanges, debouncedTextChanges)
            .pipe(concatMap(this.applyFiltersAsync.bind(this)), takeUntilDestroyed())
            .subscribe();

        connectAdminDevelopmentScreen({
            kind: 'admin-users',
            filterFields: Object.keys(this.queryFilters()),
            read: () => ({
                filters: this.queryFilters(),
                page: this.filters().page,
                totalItems: this.totalItems(),
                totalPages: this.totalPages(),
                loading: this.isLoading(),
                error: this.loadFailed(),
                items: this.users().map(user => ({ id: user.id })),
            }),
            setFiltersAsync: async params => {
                await this.router.navigate([], { relativeTo: this.route, queryParams: params });
            },
            openEntityAsync: async id => {
                if (!this.users().some(user => user.id === id)) {
                    throw new Error('ID is not in the current list.');
                }
                await this.router.navigate(['/users', id], { queryParamsHandling: 'preserve' });
            },
        });
    }

    protected openFilters(): void {
        const { page: _page, search: _search, ...data } = this.filters();
        const dialogRef = this.dialogService.open<AdminUsersFiltersDialogComponent, AdminUsersAdvancedFilters, AdminUsersAdvancedFilters>(
            AdminUsersFiltersDialogComponent,
            { size: 'md', data },
        );
        const unregisterCleanup = this.destroyRef.onDestroy(() => {
            dialogRef.close();
        });
        dialogRef
            .afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef), finalize(unregisterCleanup))
            .subscribe(filters => {
                if (filters === undefined) {
                    return;
                }
                const before = new Map(Object.entries(adminUsersAdvancedQuery(data)));
                const changed = Object.entries(adminUsersAdvancedQuery(filters)).filter(([field, value]) => value !== before.get(field));
                if (changed.length > 0) {
                    this.filterChanges.next(Object.fromEntries(changed));
                }
            });
    }

    protected removeFilter(field: AdminUsersFilterKey): void {
        this.filterChanges.next({ [field]: adminUsersAdvancedQuery(DEFAULT_ADMIN_USERS_FILTERS)[field] });
    }

    protected clearAdvancedFilters(): void {
        this.filterChanges.next(adminUsersAdvancedQuery(DEFAULT_ADMIN_USERS_FILTERS));
    }

    protected loadUsers(): void {
        this.request.set(this.buildRequest());
    }

    protected async selectSortAsync(sort: AdminUsersSort): Promise<void> {
        return applyAdminTableSortAsync(this.router, this.route, sort, this.tablePreferences.saveSort);
    }

    protected openCreate(): void {
        const dialogRef = this.dialogService.open<AdminUserCreateDialogComponent, never, boolean>(AdminUserCreateDialogComponent, {
            size: 'sm',
        });
        const unregisterCleanup = this.destroyRef.onDestroy(() => {
            dialogRef.close();
        });
        dialogRef
            .afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef), finalize(unregisterCleanup))
            .subscribe(created => {
                if (created === true) {
                    this.refreshAfterCreate();
                }
            });
    }

    protected changeTextFilter(value: FdUiInputValue): void {
        this.draftSearch.set(fdUiCoerceInputTextValue(value));
        this.textFilterChanges.next();
    }

    protected goToPage(page: number): void {
        if (this.isLoading() || page < 1 || page > this.totalPages()) {
            return;
        }

        navigateToAdminPage(this.router, this.route, page);
    }

    protected openDetails(user: AdminUser): void {
        void this.router.navigate(['/users', user.id], { queryParamsHandling: 'preserve' });
    }

    private async applyFiltersAsync(queryParams: FilterChange): Promise<void> {
        const applied = await this.router
            .navigate([], {
                relativeTo: this.route,
                queryParamsHandling: 'merge',
                queryParams: { ...queryParams, page: 1 },
            })
            .catch(() => false);
        if (!applied && !this.destroyRef.destroyed && queryParams.search === adminQueryValue(this.draftSearch())) {
            this.draftSearch.set(this.filters().search);
        }
    }

    private refreshAfterCreate(): void {
        const currentPage = this.page();
        if (currentPage === undefined || currentPage === '1') {
            this.loadUsers();
            return;
        }
        void this.router.navigate([], {
            relativeTo: this.route,
            queryParams: { page: 1 },
            queryParamsHandling: 'merge',
            replaceUrl: true,
        });
    }

    private buildRequest(): UserListRequest | undefined {
        const { page, search, feedbackCandidatesOnly, expiredTrialWithoutSubscriptionOnly, ...filters } = this.filters();
        const range = this.registrationPeriod();
        if (range === null) {
            return undefined;
        }
        const requestFilters: Record<string, string> = { ...filters, ...range };
        const sort = this.selectedSort();
        if (sort !== DEFAULT_ADMIN_USERS_SORT) {
            requestFilters['sort'] = sort;
        }
        if (feedbackCandidatesOnly) {
            requestFilters['feedbackCandidatesOnly'] = 'true';
        }
        if (expiredTrialWithoutSubscriptionOnly) {
            requestFilters['expiredTrialWithoutSubscriptionOnly'] = 'true';
        }
        return { page, search: adminQueryValue(search.trim()), filters: requestFilters };
    }
}
