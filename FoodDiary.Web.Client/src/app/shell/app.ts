import { CdkScrollable } from '@angular/cdk/scrolling';
import { DOCUMENT, ViewportScroller } from '@angular/common';
import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    type ElementRef,
    inject,
    Injector,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
    ActivatedRoute,
    ChildrenOutletContexts,
    NavigationCancel,
    NavigationCancellationCode,
    NavigationEnd,
    RouteConfigLoadEnd,
    RouteConfigLoadStart,
    Router,
    RouterOutlet,
    Scroll,
} from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdTourHostComponent } from 'fd-tour';
import { FdUiTopLoaderComponent } from 'fd-ui-kit';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastHostComponent } from 'fd-ui-kit/toast/fd-ui-toast-host';
import { filter, from, map, merge, switchMap } from 'rxjs';

import { AppUpdateNoticeComponent } from '../components/shared/app-update-notice/app-update-notice';
import { AuthRecoveryNoticeDirective } from '../components/shared/auth-recovery-notice/auth-recovery-notice.directive';
import { MarketingConsentComponent } from '../components/shared/marketing-consent/marketing-consent';
import { PwaInstallBannerComponent } from '../components/shared/pwa-install-banner/pwa-install-banner';
import { stripQueryAndFragment, usesPublicSiteChrome } from '../config/public-site-paths';
import { QuickMealPanelComponent } from '../features/meals/contracts/quick-meal-drawer';
import { PublicSiteFooterComponent } from '../features/public/contracts/public-site-chrome';
import { PublicSiteHeaderComponent } from '../features/public/contracts/public-site-header';
import { AuthService } from '../services/auth.service';
import { GlobalLoadingService } from '../services/global-loading.service';
import { RouteLoadingService } from '../services/route-loading.service';
import { type SeoData, SeoService } from '../services/seo.service';
import { SessionEventsService } from '../shared/auth/session-events.service';
import { LocalizationService } from '../shared/i18n/localization.service';
import { NotificationRealtimeService } from '../shared/notifications/notification-realtime.service';
import { PushNotificationService } from '../shared/notifications/push-notification.service';
import { PushNotificationReadSyncService } from '../shared/notifications/push-notification-read-sync.service';
import { BrowserWindowService } from '../shared/platform/browser-window.service';
import { ViewportService } from '../shared/platform/viewport.service';
import { PwaInstallPromotionService } from '../shared/service-worker/pwa-install-promotion.service';
import { ThemeService } from '../shared/theme/theme.service';
import { parseRouteSeoData } from './app-lib/app-seo-data.utils';
import { confirmRoutedEditorDepartureAsync } from './app-lib/routed-editor-departure';
import { SidebarComponent } from './sidebar/sidebar';

const SESSION_ROUTE_PENDING_CLASS = 'fd-session-route-pending';
type AppShellMode = 'authenticated' | 'public';

@Component({
    selector: 'fd-root',
    imports: [
        CdkScrollable,
        RouterOutlet,
        SidebarComponent,
        QuickMealPanelComponent,
        FdUiToastHostComponent,
        FdUiTopLoaderComponent,
        FdTourHostComponent,
        TranslatePipe,
        PublicSiteHeaderComponent,
        PublicSiteFooterComponent,
        AppUpdateNoticeComponent,
        AuthRecoveryNoticeDirective,
        PwaInstallBannerComponent,
        MarketingConsentComponent,
    ],
    templateUrl: './app.html',
    styleUrl: './app.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppComponent {
    private readonly authService = inject(AuthService);
    private readonly router = inject(Router);
    private readonly activatedRoute = inject(ActivatedRoute);
    private readonly seoService = inject(SeoService);
    private readonly localizationService = inject(LocalizationService);
    private readonly translate = inject(TranslateService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly injector = inject(Injector);
    private readonly globalLoadingService = inject(GlobalLoadingService);
    private readonly routeLoadingService = inject(RouteLoadingService);
    private readonly themeService = inject(ThemeService);
    private readonly document = inject(DOCUMENT);
    private readonly browserWindow = inject(BrowserWindowService);
    private readonly viewport = inject(ViewportService);
    private readonly viewportScroller = inject(ViewportScroller);
    private readonly outletContexts = inject(ChildrenOutletContexts);
    private readonly installPromotion = inject(PwaInstallPromotionService);
    private readonly sessionEvents = inject(SessionEventsService);
    private readonly dialogService = inject(FdUiDialogService);

    protected readonly tabletCollapsed = signal(true);
    protected readonly desktopCollapsed = signal(false);
    private readonly pageViewport = viewChild<ElementRef<HTMLElement>>('pageViewport');
    private readonly publicFooter = viewChild(PublicSiteFooterComponent);
    protected readonly marketingSettingsOpen = signal(false);
    private readonly completedUrl = signal<string | null>(null);
    private publicScrollNavigationId: number | null = null;

    protected readonly isAuthenticated = this.authService.isAuthenticated;
    protected readonly isImpersonating = this.authService.isImpersonating;
    protected readonly impersonationReason = this.authService.impersonationReason;
    protected readonly shellMode = signal<AppShellMode>(this.getShellMode());
    protected readonly routeContentActive = signal(true);
    protected readonly usesAuthenticatedShell = computed(() => this.isAuthenticated() && this.shellMode() === 'authenticated');
    protected readonly isTopLoaderVisible = computed(() => this.globalLoadingService.isVisible() || this.routeLoadingService.isVisible());
    protected readonly currentUrl = computed(() => this.completedUrl() ?? this.router.url);
    protected readonly currentPath = computed(() => this.getCurrentPath(this.currentUrl()));
    protected readonly skipToMainHref = computed(() => `${this.currentUrl().split('#', 1)[0]}#main-content`);
    protected readonly usesPublicSiteChrome = computed(() => usesPublicSiteChrome(this.currentPath(), this.isAuthenticated()));
    protected readonly isSidebarCollapsed = computed(() =>
        this.viewport.isSidebarRail() ? this.tabletCollapsed() : this.desktopCollapsed(),
    );
    protected readonly usesCompactMobileNavigation = computed(() => {
        const path = this.currentPath();
        return path === '/' || path === '/dashboard';
    });
    protected readonly confirmAppReloadAsync = async (): Promise<boolean> => {
        return confirmRoutedEditorDepartureAsync(this.outletContexts);
    };
    protected readonly showInstallPromotion = computed(
        () =>
            this.usesAuthenticatedShell() &&
            this.usesCompactMobileNavigation() &&
            !this.isImpersonating() &&
            this.installPromotion.shouldShowBanner(),
    );

    protected closeMarketingSettings(): void {
        if (this.marketingSettingsOpen()) {
            this.publicFooter()?.focusMarketingSettings();
        } else {
            this.document.getElementById('main-content')?.focus({ preventScroll: true });
        }
        this.marketingSettingsOpen.set(false);
    }

    public constructor() {
        effect(() => {
            const url = this.completedUrl();
            if (url !== null) {
                const isAuthenticated = this.isAuthenticated();
                untracked(() => {
                    this.themeService.applyThemeForRoute(url, isAuthenticated);
                });
            }
        });
        effect(() => {
            if (!this.usesPublicSiteChrome()) {
                this.marketingSettingsOpen.set(false);
            }
        });
        this.sessionEvents.localSessionInvalidating$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
            this.routeContentActive.set(false);
            this.dialogService.closeAll();
        });
        this.sessionEvents.sessionEnded$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
            this.routeContentActive.set(false);
            this.dialogService.closeAll();
        });
        effect(() => {
            const active = this.usesAuthenticatedShell() && !this.isImpersonating();
            untracked(() => {
                this.installPromotion.setActive(active);
            });
        });
        this.viewportScroller.setHistoryScrollRestoration('manual');
        if (this.browserWindow.isAvailable()) {
            this.injector.get(NotificationRealtimeService);
            this.injector.get(PushNotificationService);
            this.injector.get(PushNotificationReadSyncService);
        }

        this.observeNavigationCompletion();

        // Router Scroll arrives after the new view renders. Workspace routes
        // scroll inside the shell on every viewport.
        this.router.events
            .pipe(
                filter((event): event is Scroll => event instanceof Scroll),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe(event => {
                if (event.scrollBehavior === 'manual') {
                    return;
                }
                const isPublic = this.usesPublicSiteChrome();
                if (isPublic && event.routerEvent.id !== this.publicScrollNavigationId) {
                    return;
                }
                const behavior = this.navigationScrollBehavior(event.routerEvent.id, isPublic);
                this.pageViewport()?.nativeElement.scrollTo({ top: 0, left: 0, behavior });
                this.viewportScroller.scrollToPosition([0, 0], { behavior });
            });

        this.observeRouteSeo();

        this.router.events
            .pipe(
                filter(event => event instanceof RouteConfigLoadStart || event instanceof RouteConfigLoadEnd),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe(event => {
                if (event instanceof RouteConfigLoadStart) {
                    this.routeLoadingService.beginLoad();
                    return;
                }

                this.routeLoadingService.endLoad();
            });
    }

    private navigationScrollBehavior(id: number, isPublic: boolean): ScrollBehavior {
        const navigation = this.router.lastSuccessfulNavigation();
        if (!isPublic && (navigation?.id !== id || navigation.extras.info !== 'smooth-scroll-to-top')) {
            return 'instant';
        }
        return this.browserWindow.matchMedia('(prefers-reduced-motion: reduce)')?.matches === true ? 'instant' : 'smooth';
    }

    private observeRouteSeo(): void {
        const navigations = this.router.events.pipe(
            filter((event): event is NavigationEnd => event instanceof NavigationEnd),
            map(event => event.urlAfterRedirects),
        );
        const languageChanges = this.translate.onLangChange.pipe(map(() => this.router.url));
        merge(navigations, languageChanges)
            .pipe(
                switchMap(url => from(this.localizationService.loadTranslationsForRouteAsync(url))),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe(() => {
                const seo = this.getMergedSeoData(this.activatedRoute);
                this.seoService.update({ ...seo, path: this.router.url });
            });
    }

    private getDeepestRoute(route: ActivatedRoute): ActivatedRoute {
        while (route.firstChild !== null) {
            route = route.firstChild;
        }
        return route;
    }

    private getMergedSeoData(route: ActivatedRoute): SeoData {
        const deepestRoute = this.getDeepestRoute(route);

        return deepestRoute.pathFromRoot.reduce<SeoData>((seo, routePart) => {
            const routeSeo = parseRouteSeoData(routePart.snapshot.data['seo']);
            return routeSeo === null ? seo : { ...seo, ...routeSeo };
        }, {});
    }

    private getShellMode(): AppShellMode {
        return this.getDeepestRoute(this.activatedRoute).snapshot.data['shell'] === 'public' ? 'public' : 'authenticated';
    }

    private observeNavigationCompletion(): void {
        this.router.events
            .pipe(
                filter(
                    event =>
                        event instanceof NavigationEnd ||
                        (event instanceof NavigationCancel && event.code === NavigationCancellationCode.GuardRejected),
                ),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe(event => {
                this.document.documentElement.classList.remove(SESSION_ROUTE_PENDING_CLASS);
                if (!(event instanceof NavigationEnd)) {
                    return;
                }
                const nextPath = this.getCurrentPath(event.urlAfterRedirects);
                this.publicScrollNavigationId =
                    nextPath !== this.currentPath() && usesPublicSiteChrome(nextPath, this.isAuthenticated()) ? event.id : null;
                this.completedUrl.set(event.urlAfterRedirects);
                afterNextRender(
                    () => {
                        this.document.documentElement.setAttribute('data-app-ready', 'true');
                    },
                    { injector: this.injector },
                );
                this.shellMode.set(this.getShellMode());
                const requiresSession = this.getDeepestRoute(this.activatedRoute).pathFromRoot.some(
                    route => route.snapshot.data['requiresSession'] === true,
                );
                this.routeContentActive.set(!requiresSession || this.isAuthenticated());
            });
    }

    private getCurrentPath(url = this.router.url): string {
        const path = stripQueryAndFragment(url);
        return path.endsWith('/') && path.length > 1 ? path.slice(0, -1) : path;
    }

    protected stopImpersonation(): void {
        void this.authService.onLogoutAsync(false);
    }

    protected toggleSidebar(): void {
        const preference = this.viewport.isSidebarRail() ? this.tabletCollapsed : this.desktopCollapsed;
        preference.update(collapsed => !collapsed);
    }
}
