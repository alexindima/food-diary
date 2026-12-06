import { inject, Service, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { convertToParamMap, NavigationEnd, Router } from '@angular/router';

import { adminPeriod } from './admin-period';

export type AdminReportingPeriod = { period: string; from?: string; to?: string };
export const ADMIN_REPORTING_ROUTE = 'adminReportingPeriod';

export class AdminReportingRoute {
    public constructor(
        public readonly defaultPeriod: string,
        public readonly prefix: string,
    ) {}
}

@Service()
export class AdminReportingPeriodState {
    private readonly router = inject(Router);
    private readonly current = signal<AdminReportingPeriod | null>(null);

    public readonly selection = this.current.asReadonly();

    public constructor() {
        this.router.events.pipe(takeUntilDestroyed()).subscribe(event => {
            if (event instanceof NavigationEnd) {
                this.rememberActivePeriod();
            }
        });
    }

    private rememberActivePeriod(): void {
        let route = this.router.routerState.snapshot.root;
        while (route.firstChild !== null) {
            route = route.firstChild;
        }
        const settings: unknown = route.routeConfig?.data?.[ADMIN_REPORTING_ROUTE];
        if (!(settings instanceof AdminReportingRoute)) {
            return;
        }
        const { defaultPeriod, prefix } = settings;
        const query = route.queryParamMap;
        const period = query.get(`${prefix}period`) ?? defaultPeriod;
        const range = adminPeriod(convertToParamMap({ period, from: query.get(`${prefix}from`), to: query.get(`${prefix}to`) }));
        if (range !== null) {
            // Keep presets relative. The API adapters calculate their own UTC boundaries from the URL.
            this.current.set(period === 'custom' ? { period, ...range } : { period });
        }
    }
}
