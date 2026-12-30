import { DOCUMENT, isPlatformBrowser, isPlatformServer } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { inject, makeStateKey, PLATFORM_ID, Service, type StateKey, TransferState } from '@angular/core';
import { TranslateLoader, type TranslationObject } from '@ngx-translate/core';
import { catchError, forkJoin, map, type Observable, of, shareReplay, tap, throwError } from 'rxjs';

import { environment } from '../../../environments/environment';
import { PUBLIC_SEO_PATHS } from '../../config/public-seo-landing-routes.config';
import {
    PUBLIC_INFORMATION_PAGES,
    PUBLIC_MARKETING_PATHS,
    REFUND_POLICY_PATH,
    stripPublicLocale,
    TERMS_OF_SERVICE_PATH,
} from '../../config/public-site-paths';
import { BrowserWindowService } from '../platform/browser-window.service';
import { SERVER_TRANSLATIONS, type TranslationBundle } from './server-translations.token';

type TranslationDictionary = TranslationObject;
type RouteTranslationBundle = Exclude<TranslationBundle, 'core'>;

function makeTranslationStateKey(lang: string, bundle: TranslationBundle): StateKey<TranslationDictionary> {
    return makeStateKey<TranslationDictionary>(`fd-i18n:${lang}:${bundle}`);
}

@Service()
export class FoodDiaryTranslationLoader extends TranslateLoader {
    private readonly http = inject(HttpClient);
    private readonly browserWindow = inject(BrowserWindowService);
    private readonly document = inject(DOCUMENT);
    private readonly platformId = inject(PLATFORM_ID);
    private readonly transferState = inject(TransferState);
    private readonly serverTranslations = inject(SERVER_TRANSLATIONS, { optional: true });

    private readonly cache = new Map<string, Observable<TranslationDictionary>>();

    public getTranslation(lang: string): Observable<TranslationDictionary> {
        const path = this.browserWindow.getPathname() ?? this.document.location.pathname;
        return this.loadBundles(lang, this.getRouteBundle(path)).pipe(catchError(() => of({})));
    }

    public loadApplicationTranslations(lang: string): Observable<TranslationDictionary> {
        return this.loadBundles(lang, 'app');
    }

    public discardServerApplicationTranslations(lang: string): void {
        if (isPlatformServer(this.platformId)) {
            this.transferState.remove(makeTranslationStateKey(lang, 'core'));
            this.transferState.remove(makeTranslationStateKey(lang, 'app'));
        }
    }

    public loadRouteTranslations(lang: string, pathname: string): Observable<TranslationDictionary> {
        return this.loadBundles(lang, this.getRouteBundle(pathname));
    }

    public isPublicRoute(pathname: string): boolean {
        return this.isPublicPath(pathname);
    }

    private loadBundles(lang: string, routeBundle: RouteTranslationBundle): Observable<TranslationDictionary> {
        return forkJoin([this.loadBundle(lang, 'core'), this.loadBundle(lang, routeBundle)]).pipe(map(mergeTranslations));
    }

    private loadBundle(lang: string, bundle: TranslationBundle): Observable<TranslationDictionary> {
        const key = `${lang}:${bundle}`;
        const cached = this.cache.get(key);
        if (cached !== undefined) {
            return cached;
        }

        const transferStateKey = makeTranslationStateKey(lang, bundle);
        const packaged = this.serverTranslations?.[lang]?.[bundle];
        if (packaged !== undefined && isPlatformServer(this.platformId)) {
            this.transferState.set(transferStateKey, packaged);
            const request = of(packaged);
            this.cache.set(key, request);
            return request;
        }
        if (isPlatformBrowser(this.platformId) && this.transferState.hasKey(transferStateKey)) {
            const transferred = this.transferState.get(transferStateKey, {});
            this.transferState.remove(transferStateKey);
            const request = of(transferred).pipe(shareReplay({ bufferSize: 1, refCount: false }));
            this.cache.set(key, request);
            return request;
        }

        const url = `./assets/i18n/${lang}/${bundle}.json?v=${environment.buildVersion ?? 'dev'}`;
        const request = this.http.get<TranslationDictionary>(url).pipe(
            tap(translations => {
                if (isPlatformServer(this.platformId)) {
                    this.transferState.set(transferStateKey, translations);
                }
            }),
            catchError((error: unknown) => {
                this.cache.delete(key);
                return throwError(() => error);
            }),
            shareReplay({ bufferSize: 1, refCount: false }),
        );
        this.cache.set(key, request);
        return request;
    }

    private getRouteBundle(pathname: string): RouteTranslationBundle {
        const normalizedPath = normalizePath(pathname);
        if (this.isLandingPath(normalizedPath)) {
            return 'landing';
        }

        if (normalizedPath === '/privacy-policy' || normalizedPath === TERMS_OF_SERVICE_PATH || normalizedPath === REFUND_POLICY_PATH) {
            return 'privacy';
        }

        if (this.isSeoPath(normalizedPath)) {
            return 'seo';
        }

        if (PUBLIC_INFORMATION_PAGES.some(page => normalizedPath === `/${page.path}`)) {
            return 'seo';
        }

        return 'app';
    }

    private isPublicPath(pathname: string): boolean {
        const normalizedPath = normalizePath(pathname);
        return this.isLandingPath(normalizedPath) || PUBLIC_MARKETING_PATHS.has(normalizedPath);
    }

    private isLandingPath(normalizedPath: string): boolean {
        return normalizedPath === '/' || normalizedPath.startsWith('/auth');
    }

    private isSeoPath(normalizedPath: string): boolean {
        return PUBLIC_SEO_PATHS.has(normalizedPath);
    }
}

function normalizePath(pathname: string): string {
    return stripPublicLocale(pathname).toLowerCase();
}

function mergeTranslations(parts: readonly TranslationDictionary[]): TranslationDictionary {
    return parts.reduce<TranslationDictionary>((result, part) => deepMerge(result, part), {});
}

function deepMerge(target: TranslationDictionary, source: TranslationDictionary): TranslationDictionary {
    const output: TranslationDictionary = { ...target };

    for (const [key, value] of Object.entries(source)) {
        const targetValue = output[key];
        output[key] = isDictionary(targetValue) && isDictionary(value) ? deepMerge(targetValue, value) : value;
    }

    return output;
}

function isDictionary(value: unknown): value is TranslationDictionary {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
