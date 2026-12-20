import { DOCUMENT } from '@angular/common';
import { afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, Injector, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { isActive, type IsActiveMatchOptions, NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
    FdUiSelectComponent,
    FdUiSidebarComponent,
    type FdUiSidebarRouteItem,
    type FdUiSidebarSection,
    FdUiTabsComponent,
} from 'fd-ui-kit';

import { AdminMailInboxPreferences } from './features/admin-mail-inbox/lib/admin-mail-inbox-preferences';
import { AdminMailUnreadSummary } from './features/admin-mail-inbox/lib/admin-mail-unread-summary';

type AdminPageHeader = {
    title: string;
    subtitle: string;
};

const exactAdminPath: IsActiveMatchOptions = { paths: 'exact', queryParams: 'ignored', matrixParams: 'ignored', fragment: 'ignored' };

const ADMIN_PAGE_HEADERS: Readonly<Record<string, AdminPageHeader>> = {
    '/': { title: 'ADMIN_NAV.DASHBOARD', subtitle: 'ADMIN_SUBTITLE.DASHBOARD' },
    '/users': { title: 'ADMIN_NAV.ACCOUNTS', subtitle: 'ADMIN_SUBTITLE.ACCOUNTS' },
    '/features': { title: 'ADMIN_NAV.FEATURES', subtitle: 'ADMIN_FEATURES.SUBTITLE' },
    '/users/login-activity': { title: 'ADMIN_NAV.LOGINS', subtitle: 'ADMIN_SUBTITLE.LOGINS' },
    '/users/impersonation-sessions': {
        title: 'ADMIN_NAV.SESSIONS',
        subtitle: 'ADMIN_SUBTITLE.SESSIONS',
    },
    '/ai-usage': { title: 'ADMIN_NAV.AI', subtitle: 'ADMIN_SUBTITLE.AI' },
    '/analytics/retention': { title: 'ADMIN_NAV.RETENTION', subtitle: 'ADMIN_RETENTION.SUBTITLE' },
    '/audit': { title: 'ADMIN_NAV.AUDIT', subtitle: 'ADMIN_AUDIT.SUBTITLE' },
    '/bugs': { title: 'ADMIN_NAV.BUGS', subtitle: 'ADMIN_BUGS.SUBTITLE' },
    '/ai-prompts': { title: 'ADMIN_NAV.PROMPTS', subtitle: 'ADMIN_PROMPTS.SUBTITLE' },
    '/acquisition': { title: 'ADMIN_NAV.ACQUISITION', subtitle: 'ADMIN_SUBTITLE.ACQUISITION' },
    '/billing': { title: 'ADMIN_NAV.BILLING', subtitle: 'ADMIN_SUBTITLE.BILLING' },
    '/email-templates': { title: 'ADMIN_NAV.TEMPLATES', subtitle: 'ADMIN_SUBTITLE.TEMPLATES' },
    '/mail-inbox': { title: 'ADMIN_NAV.MAIL', subtitle: 'ADMIN_SUBTITLE.MAIL' },
    '/feedback': { title: 'ADMIN_FEEDBACK.TITLE', subtitle: 'ADMIN_FEEDBACK.SUBTITLE' },
    '/daily-advices': { title: 'ADMIN_NAV.DAILY_ADVICES', subtitle: 'ADMIN_SUBTITLE.DAILY_ADVICES' },
    '/catalog': { title: 'ADMIN_CATALOG_TRANSFER.TITLE', subtitle: 'ADMIN_CATALOG_TRANSFER.SUBTITLE' },
    '/lessons': { title: 'ADMIN_NAV.LESSONS', subtitle: 'ADMIN_SUBTITLE.LESSONS' },
    '/achievements': { title: 'ADMIN_NAV.ACHIEVEMENTS', subtitle: 'ADMIN_SUBTITLE.ACHIEVEMENTS' },
    '/moderation': { title: 'ADMIN_NAV.MODERATION', subtitle: 'ADMIN_SUBTITLE.MODERATION' },
};

const ADMIN_TOOL_LINKS = [
    { id: 'features', icon: 'flag', key: 'ADMIN_NAV.FEATURES', route: '/features' },
    { id: 'meal-plans', icon: 'restaurant_menu', key: 'ADMIN_MEAL_PLANS.TITLE', route: '/meal-plans' },
    { id: 'catalog', icon: 'import_export', key: 'ADMIN_CATALOG_TRANSFER.TITLE', route: '/catalog' },
    { id: 'ai-usage', icon: 'smart_toy', key: 'ADMIN_NAV.AI', route: '/ai-usage' },
    { id: 'retention', icon: 'timeline', key: 'ADMIN_NAV.RETENTION', route: '/analytics/retention' },
    { id: 'audit', icon: 'history', key: 'ADMIN_NAV.AUDIT', route: '/audit' },
    { id: 'bugs', icon: 'bug_report', key: 'ADMIN_NAV.BUGS', route: '/bugs' },
    { id: 'ai-prompts', icon: 'edit_note', key: 'ADMIN_NAV.PROMPTS', route: '/ai-prompts' },
    { id: 'acquisition', icon: 'campaign', key: 'ADMIN_NAV.ACQUISITION', route: '/acquisition' },
    { id: 'billing', icon: 'payments', key: 'ADMIN_NAV.BILLING', route: '/billing' },
    { id: 'email-templates', icon: 'mail', key: 'ADMIN_NAV.TEMPLATES', route: '/email-templates' },
    { id: 'feedback', icon: 'feedback', key: 'ADMIN_FEEDBACK.TITLE', route: '/feedback' },
    { id: 'daily-advices', icon: 'lightbulb', key: 'ADMIN_NAV.DAILY_ADVICES', route: '/daily-advices' },
    { id: 'lessons', icon: 'school', key: 'ADMIN_NAV.LESSONS', route: '/lessons' },
    { id: 'achievements', icon: 'emoji_events', key: 'ADMIN_NAV.ACHIEVEMENTS', route: '/achievements' },
    { id: 'moderation', icon: 'gavel', key: 'ADMIN_NAV.MODERATION', route: '/moderation' },
];

@Component({
    selector: 'app-root',
    imports: [FdUiSelectComponent, RouterOutlet, FdUiSidebarComponent, FdUiTabsComponent, TranslatePipe],
    templateUrl: './app.html',
    styleUrl: './app.scss',
    providers: [AdminMailInboxPreferences, AdminMailUnreadSummary],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppComponent {
    private readonly router = inject(Router);
    private readonly document = inject(DOCUMENT);
    private readonly injector = inject(Injector);
    private readonly destroyRef = inject(DestroyRef);
    private readonly translate = inject(TranslateService);
    private readonly mailUnread = inject(AdminMailUnreadSummary);

    protected readonly isUsersSectionExpanded = signal(true);
    private readonly isUsersRoute = isActive('/users', this.router, { paths: 'subset', queryParams: 'ignored' });
    protected readonly currentUrl = computed(() => {
        const url = this.router.lastSuccessfulNavigation()?.finalUrl;
        return url === undefined ? this.router.url : this.router.serializeUrl(url);
    });
    protected readonly currentPath = computed(() => this.currentUrl().replace(/[?#].*$/su, ''));
    protected readonly isSignIn = computed(() => this.currentPath() === '/sign-in');
    protected readonly skipToMainHref = computed(() => `${this.currentUrl().replace(/#.*$/su, '')}#admin-main-content`);
    private readonly language = toSignal(this.translate.onLangChange);
    protected readonly currentSection = computed(
        () =>
            [...this.mobileItems()]
                .sort((a, b) => b.route.length - a.route.length)
                .find(item => this.currentPath() === item.route || (item.route !== '/' && this.currentPath().startsWith(`${item.route}/`)))
                ?.route ?? this.currentPath(),
    );
    protected readonly isMailRoute = computed(() => ['/mail-inbox', '/outgoing-emails', '/mail-dmarc'].includes(this.currentPath()));
    private readonly unreadCount = computed(() => this.mailUnread.value()?.totalUnread ?? 0);
    protected readonly mailTabs = computed(() => {
        this.language();
        const count = this.unreadCount();
        return [
            {
                value: '/mail-inbox',
                labelKey: 'ADMIN_OUTGOING.INCOMING',
                badge: count > 0 ? count : undefined,
                badgeLabel: count > 0 ? String(this.translate.instant('ADMIN_MAIL_INBOX.UNREAD_COUNT', { count })) : undefined,
            },
            { value: '/outgoing-emails', labelKey: 'ADMIN_OUTGOING.OUTGOING' },
            { value: '/mail-dmarc', labelKey: 'ADMIN_DMARC.TAB' },
        ];
    });
    protected readonly pageHeader = computed(() =>
        ['/users', '/email-templates', '/lessons', '/ai-prompts'].includes(this.currentSection())
            ? null
            : (ADMIN_PAGE_HEADERS[this.currentSection()] ?? null),
    );
    protected readonly mobileItems = computed(() => [
        ...this.sidebarSections().flatMap(section =>
            section.items.map(({ route, label, badge = 0 }: FdUiSidebarRouteItem) => ({
                route,
                label: badge > 0 ? `${label} (${badge})` : label,
            })),
        ),
        { route: '/outgoing-emails', label: String(this.translate.instant('ADMIN_OUTGOING.OUTGOING')) },
        { route: '/mail-dmarc', label: String(this.translate.instant('ADMIN_DMARC.TAB')) },
    ]);
    protected readonly sidebarSections = computed(() => {
        this.language();
        return [
            {
                id: 'admin-primary',
                items: [
                    {
                        id: 'dashboard',
                        icon: 'dashboard',
                        label: String(this.translate.instant('ADMIN_NAV.DASHBOARD')),
                        route: '/',
                        activeMatchOptions: exactAdminPath,
                    },
                ],
            },
            {
                id: 'users',
                title: String(this.translate.instant('ADMIN_NAV.USERS')),
                collapsible: true,
                expanded: this.isUsersRoute() || this.isMailRoute() || this.isUsersSectionExpanded(),
                secondary: true,
                items: [
                    {
                        id: 'users-accounts',
                        icon: 'group',
                        label: String(this.translate.instant('ADMIN_NAV.ACCOUNTS')),
                        route: '/users',
                        activeMatchOptions: exactAdminPath,
                    },
                    {
                        id: 'mail-inbox',
                        icon: 'inbox',
                        label: String(this.translate.instant('ADMIN_OUTGOING.MAIL')),
                        route: '/mail-inbox',
                        badge: this.unreadCount(),
                    },
                    {
                        id: 'users-login-activity',
                        icon: 'login',
                        label: String(this.translate.instant('ADMIN_NAV.LOGINS')),
                        route: '/users/login-activity',
                    },
                    {
                        id: 'users-impersonation-sessions',
                        icon: 'admin_panel_settings',
                        label: String(this.translate.instant('ADMIN_NAV.SESSIONS')),
                        route: '/users/impersonation-sessions',
                    },
                ],
            },
            {
                id: 'admin-tools',
                items: ADMIN_TOOL_LINKS.map(item => ({
                    id: item.id,
                    icon: item.icon,
                    route: item.route,
                    label: String(this.translate.instant(item.key)),
                })),
            },
        ] satisfies FdUiSidebarSection[];
    });

    public constructor() {
        effect(() => {
            const active = this.router.lastSuccessfulNavigation() !== null && !this.isSignIn() && this.currentPath() !== '/unauthorized';
            this.mailUnread.setMode(active ? (this.isMailRoute() ? 'mail' : 'sidebar') : 'off');
        });
        this.router.events.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(event => {
            if (event instanceof NavigationEnd) {
                afterNextRender(
                    () => {
                        this.document.documentElement.setAttribute('data-app-ready', 'true');
                    },
                    {
                        injector: this.injector,
                    },
                );
            }
        });
    }

    protected onSidebarSectionToggled(sectionId: string): void {
        if (sectionId !== 'users') {
            return;
        }

        this.isUsersSectionExpanded.update(isExpanded => !isExpanded);
    }

    protected readonly mobileOptions = computed(() => this.mobileItems().map(item => ({ value: item.route, label: item.label })));

    protected onMobileRouteChange(route: string | null): void {
        if (route === null || route.length === 0 || route === this.currentPath()) {
            return;
        }

        void this.router.navigateByUrl(route);
    }
}
