import { NgTemplateOutlet } from '@angular/common';
import {
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    computed,
    type ElementRef,
    inject,
    input,
    output,
    type Signal,
    signal,
    viewChild,
} from '@angular/core';
import { isActive, type IsActiveMatchOptions, Router, RouterModule } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiHintDirective, FdUiIconComponent, FdUiModalDirective } from 'fd-ui-kit';

import type { MobileSheetId, SidebarActionId, SidebarDirectRouteRequest, SidebarRouteItem } from '../sidebar-lib/sidebar.models';
import { ASSISTANT_ITEM, BODY_TRACKING_ITEMS, FOOD_TRACKING_ITEMS, MOBILE_REPORT_ITEMS } from '../sidebar-lib/sidebar-navigation.config';
import {
    getSidebarMobileSheetLabelKey,
    getSidebarMobileSheetRouteItems,
    isSidebarRouterLinkActivation,
} from '../sidebar-lib/sidebar-view.utils';
import { SidebarRouteLinksComponent } from '../sidebar-route-links/sidebar-route-links';

const SECTION_MATCH: IsActiveMatchOptions = {
    paths: 'subset',
    queryParams: 'ignored',
    matrixParams: 'ignored',
    fragment: 'ignored',
};

function sectionActive(router: Router, items: readonly SidebarRouteItem[]): Signal<boolean> {
    const routes = items.map(item => isActive(item.route, router, SECTION_MATCH));
    return computed(() => routes.some(active => active()));
}

@Component({
    selector: 'fd-sidebar-mobile',
    imports: [
        NgTemplateOutlet,
        FdUiModalDirective,
        RouterModule,
        FdUiHintDirective,
        FdUiIconComponent,
        SidebarRouteLinksComponent,
        TranslatePipe,
    ],
    templateUrl: './sidebar-mobile.html',
    styleUrls: ['../sidebar-route-links/sidebar-route-links.scss', '../sidebar.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SidebarMobileComponent {
    private readonly router = inject(Router);

    public readonly pendingRoute = input.required<string | null>();
    public readonly unreadNotificationCount = input.required<number>();
    public readonly mobileSheet = input.required<MobileSheetId>();
    public readonly isAdmin = input.required<boolean>();
    public readonly assistantAvailable = input(false);

    public readonly directRouteClick = output<SidebarDirectRouteRequest>();
    public readonly closeMenus = output();
    public readonly foodToggle = output<HTMLElement>();
    public readonly bodyToggle = output<HTMLElement>();
    public readonly reportsToggle = output<HTMLElement>();
    public readonly userToggle = output<HTMLElement>();
    public readonly mobileAction = output<SidebarActionId>();
    public readonly routeSelected = output<SidebarRouteItem>();

    private readonly reportActive = sectionActive(this.router, MOBILE_REPORT_ITEMS);
    private readonly assistantActive = isActive(ASSISTANT_ITEM.route, this.router, SECTION_MATCH);
    protected readonly dashboardMatch: IsActiveMatchOptions = { ...SECTION_MATCH, paths: 'exact' };
    protected readonly isFoodCurrent = sectionActive(this.router, FOOD_TRACKING_ITEMS);
    protected readonly isBodyCurrent = sectionActive(this.router, BODY_TRACKING_ITEMS);
    protected readonly isReportsCurrent = computed(() => this.reportActive() || (this.assistantAvailable() && this.assistantActive()));
    protected readonly isUserCurrent = isActive('/profile', this.router, SECTION_MATCH);

    private readonly mobileNav = viewChild.required<ElementRef<HTMLElement>>('mobileNav');
    private lastOpenSheet: MobileSheetId = null;
    protected readonly sheetBottom = signal(0);
    protected readonly isFoodOpen = computed(() => this.mobileSheet() === 'food');
    protected readonly isBodyOpen = computed(() => this.mobileSheet() === 'body');
    protected readonly isReportsOpen = computed(() => this.mobileSheet() === 'reports');
    protected readonly isUserOpen = computed(() => this.mobileSheet() === 'user');
    protected readonly isSheetOpen = computed(() => this.mobileSheet() !== null);
    protected readonly activeSheetLabelKey = computed(() => getSidebarMobileSheetLabelKey(this.mobileSheet()));
    protected readonly activeRouteItems = computed<SidebarRouteItem[]>(() =>
        getSidebarMobileSheetRouteItems(
            this.mobileSheet(),
            FOOD_TRACKING_ITEMS,
            BODY_TRACKING_ITEMS,
            this.assistantAvailable() ? [...MOBILE_REPORT_ITEMS, ASSISTANT_ITEM] : MOBILE_REPORT_ITEMS,
        ),
    );

    public constructor() {
        afterRenderEffect(onCleanup => {
            const nav = this.mobileNav().nativeElement;
            const sheet = this.mobileSheet();
            const previousSheet = this.lastOpenSheet;
            this.lastOpenSheet = sheet;
            const update = (): void => {
                this.sheetBottom.set(nav.getBoundingClientRect().height);
            };
            update();
            const Observer = nav.ownerDocument.defaultView?.ResizeObserver;
            if (Observer !== undefined) {
                const observer = new Observer(update);
                observer.observe(nav);
                onCleanup(() => {
                    observer.disconnect();
                });
            }
            if (sheet === null && previousSheet !== null && nav.closest('[inert]') === null) {
                nav.querySelector<HTMLElement>(`[data-mobile-sheet="${previousSheet}"]`)?.focus();
            }
        });
    }

    protected activateDirectRoute(event: MouseEvent, request: SidebarDirectRouteRequest): void {
        if (isSidebarRouterLinkActivation(event)) {
            this.directRouteClick.emit(request);
            this.closeMenus.emit();
        }
    }
}
