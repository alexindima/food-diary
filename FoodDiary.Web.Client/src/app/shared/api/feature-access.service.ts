import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { HttpClient, HttpContext } from '@angular/common/http';
import { computed, inject, PLATFORM_ID, Service, type Signal, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { NavigationStart, Router } from '@angular/router';
import { catchError, filter, fromEvent, map, merge, type Observable, of, take, timeout } from 'rxjs';

import { environment } from '../../../environments/environment';
import { SKIP_GLOBAL_LOADING } from '../../constants/global-loading-context.tokens';
import { AuthService } from '../../services/auth.service';
import { isRouteQueryNormalization } from '../navigation/query-normalization';
import { FeaturesSdk } from './sdk/generated/api/features.service';
import { createSdkConnection, sdkRequestOptions } from './sdk/sdk-connection';
import { requireSdkFields } from './sdk/sdk-response';

const ACCESS_TIMEOUT_MS = 10_000;

@Service()
export class FeatureAccessService {
    private readonly auth = inject(AuthService);
    private readonly http = inject(HttpClient);
    private readonly router = inject(Router);
    private readonly document = inject(DOCUMENT);
    private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
    private readonly sdk = createSdkConnection(FeaturesSdk, environment.apiUrls.features, this.http);
    private readonly revision = signal(0);
    private readonly request = computed(() => {
        const userId = this.browser ? this.auth.getUserId() : null;
        return userId === null || userId.length === 0
            ? undefined
            : { userId, session: this.auth.getSessionKey(), revision: this.revision() };
    });
    private readonly features = rxResource({
        params: this.request,
        stream: ({ params }) =>
            this.sdk.client
                .getFeatures(
                    { version: this.sdk.version },
                    'body',
                    false,
                    sdkRequestOptions(undefined, new HttpContext().set(SKIP_GLOBAL_LOADING, true)),
                )
                .pipe(
                    timeout(ACCESS_TIMEOUT_MS),
                    map(response => {
                        const { enabledFeatures } = requireSdkFields(response, ['enabledFeatures']);
                        const keys =
                            Array.isArray(enabledFeatures) && enabledFeatures.every(key => typeof key === 'string') ? enabledFeatures : [];
                        return { owner: params, keys: new Set(keys) };
                    }),
                    catchError(() => of({ owner: params, keys: new Set<string>() })),
                ),
    });
    private readonly current = computed(() => {
        const result = this.features.value();
        return result?.owner === this.request() ? result : undefined;
    });
    private readonly changes = toObservable(computed(() => ({ owner: this.request(), result: this.current() })));
    public readonly pending = computed(() => this.request() !== undefined && this.current() === undefined);

    public constructor() {
        if (this.browser) {
            merge(
                this.router.events.pipe(
                    filter(event => event instanceof NavigationStart && !isRouteQueryNormalization(this.router.currentNavigation())),
                ),
                fromEvent(this.document, 'visibilitychange').pipe(filter(() => this.document.visibilityState === 'visible')),
            )
                .pipe(takeUntilDestroyed())
                .subscribe(() => {
                    this.refresh();
                });
        }
    }

    public enabled(key: string): Signal<boolean> {
        return computed(() => this.current()?.keys.has(key) ?? false);
    }

    public refresh(): void {
        this.revision.update(value => value + 1);
    }

    public check(key: string): Observable<boolean> {
        const owner = this.request();
        if (owner === undefined) {
            return of(false);
        }
        return this.changes.pipe(
            filter(state => this.request() !== owner || (state.owner === owner && state.result !== undefined)),
            take(1),
            map(state => this.request() === owner && state.result?.keys.has(key) === true),
        );
    }
}
