import { inject, Service } from '@angular/core';
import { NavigationCancel, NavigationEnd, NavigationError, NavigationStart, Router } from '@angular/router';
import { filter } from 'rxjs';

import { environment } from '../../environments/environment';
import { stripQueryAndFragment } from '../config/public-site-paths';
import { ClientTelemetrySessionService } from '../shared/observability/client-telemetry-session.service';
import { BrowserPerformanceService } from '../shared/platform/browser-performance.service';
import { BrowserWindowService } from '../shared/platform/browser-window.service';
import { type ClientTelemetryEvent, LoggingApiService } from './logging-api.service';

type HttpOutcome = 'success' | 'client_error' | 'server_error' | 'network_error';
type RouteOutcome = 'success' | 'cancelled' | 'error';
export type ServiceWorkerFailureStage = 'check' | 'installation' | 'recovery';

const DECIMAL_ROUNDING_FACTOR = 10;
const DECIMAL_ROUNDING_DIVISOR = 10;
const UUID_SEGMENT_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const NUMERIC_SEGMENT_PATTERN = /^\d+$/u;
const NORMALIZED_ID_SEGMENT = ':id';
const CLS_ROUNDING_FACTOR = 1000;

@Service()
export class FrontendObservabilityService {
    private readonly router = inject(Router);
    private readonly loggingApiService = inject(LoggingApiService);
    private readonly browserPerformance = inject(BrowserPerformanceService);
    private readonly browserWindow = inject(BrowserWindowService);
    private readonly telemetrySession = inject(ClientTelemetrySessionService);
    private readonly navigationStarts = new Map<number, number>();
    private initialized = false;
    private readonly reportedVitals = new Map<string, number>();

    public initialize(): void {
        if (this.initialized || environment.enableClientObservability !== true || !this.browserWindow.isAvailable()) {
            return;
        }

        this.initialized = true;
        this.observeRouteTimings();
        const entryPath = this.browserWindow.getPathname() ?? this.router.url;
        if (!this.isPublicRoute(entryPath)) {
            this.observeWebVitals(entryPath);
        }
    }

    public recordClientError(error: { message: string; stack?: string; location?: string; details?: Record<string, unknown> }): void {
        this.send({
            category: 'client_error',
            name: 'global-error',
            level: 'error',
            message: error.message,
            stack: error.stack,
            location: error.location,
            details: error.details,
            timestamp: new Date().toISOString(),
            buildVersion: environment.buildVersion,
        });
    }

    public recordServiceWorkerFailure(stage: ServiceWorkerFailureStage, targetVersion?: string): void {
        this.send({
            category: 'client_error',
            name: 'global-error',
            outcome: `pwa_${stage}_failed`,
            level: stage === 'check' ? 'warning' : 'error',
            timestamp: new Date().toISOString(),
            message: `PWA service worker failure: ${stage}`,
            buildVersion: environment.buildVersion,
            details: { stage, ...(targetVersion !== undefined ? { targetVersion } : {}) },
        });
    }

    public recordHttpRequest(event: { url: string; method: string; statusCode: number; durationMs: number; outcome: HttpOutcome }): void {
        this.send({
            category: 'http_request',
            name: 'api.request',
            level: event.outcome === 'server_error' || event.outcome === 'network_error' ? 'error' : 'info',
            timestamp: new Date().toISOString(),
            location: this.getLocation(),
            route: this.router.url,
            httpMethod: event.method,
            statusCode: event.statusCode,
            durationMs: this.round(event.durationMs),
            outcome: event.outcome,
            buildVersion: environment.buildVersion,
            details: {
                url: this.normalizeUrl(event.url),
            },
        });
    }

    public recordRouteTiming(route: string, durationMs: number, outcome: RouteOutcome): void {
        this.send({
            category: 'route_timing',
            name: 'router.navigation',
            level: outcome === 'error' ? 'error' : 'info',
            timestamp: new Date().toISOString(),
            location: this.getLocation(),
            route,
            durationMs: this.round(durationMs),
            outcome,
            buildVersion: environment.buildVersion,
        });
    }

    public recordWebVital(name: string, value: number, unit: string = 'ms', details?: Record<string, unknown>): void {
        const metricId = details?.['metricId'];
        const entryRoute = details?.['entryRoute'];
        const dedupeKey = `${name}:${unit}:${typeof metricId === 'string' ? metricId : ''}`;
        if (!Number.isFinite(value) || value < 0 || this.reportedVitals.get(dedupeKey) === value) {
            return;
        }

        this.reportedVitals.set(dedupeKey, value);
        this.send({
            category: 'web_vital',
            name,
            level: 'info',
            timestamp: new Date().toISOString(),
            location: this.getLocation(),
            route: typeof entryRoute === 'string' ? entryRoute : this.router.url,
            value: unit === 'score' ? Math.round(value * CLS_ROUNDING_FACTOR) / CLS_ROUNDING_FACTOR : this.round(value),
            unit,
            buildVersion: environment.buildVersion,
            details,
        });
    }

    public recordNotificationSettingsViewed(details: Record<string, unknown>): void {
        this.send({
            category: 'user_action',
            name: 'notifications.settings.viewed',
            level: 'info',
            timestamp: new Date().toISOString(),
            location: this.getLocation(),
            route: this.router.url,
            buildVersion: environment.buildVersion,
            details,
        });
    }

    public recordNotificationPreferenceChanged(
        preference: 'push' | 'fasting' | 'social',
        enabled: boolean,
        details?: Record<string, unknown>,
    ): void {
        this.send({
            category: 'user_action',
            name: 'notifications.preference.changed',
            level: 'info',
            timestamp: new Date().toISOString(),
            location: this.getLocation(),
            route: this.router.url,
            outcome: enabled ? 'enabled' : 'disabled',
            buildVersion: environment.buildVersion,
            details: {
                preference,
                enabled,
                ...details,
            },
        });
    }

    public recordNotificationSubscriptionEvent(
        name: 'subscription.ensure' | 'subscription.remove' | 'test-push.schedule',
        outcome: 'success' | 'blocked' | 'unsupported' | 'unavailable' | 'failed',
        details?: Record<string, unknown>,
    ): void {
        this.send({
            category: 'user_action',
            name: `notifications.${name}`,
            level: outcome === 'failed' ? 'warning' : 'info',
            timestamp: new Date().toISOString(),
            location: this.getLocation(),
            route: this.router.url,
            outcome,
            buildVersion: environment.buildVersion,
            details,
        });
    }

    public recordFastingReminderPresetSelected(details: {
        presetId: string;
        firstReminderHours: number;
        followUpReminderHours: number;
    }): void {
        this.send({
            category: 'user_action',
            name: 'fasting.reminder-preset.selected',
            level: 'info',
            timestamp: new Date().toISOString(),
            location: this.getLocation(),
            route: this.router.url,
            buildVersion: environment.buildVersion,
            details,
        });
    }

    public recordFastingReminderTimingSaved(details: {
        firstReminderHours: number;
        followUpReminderHours: number;
        source: 'preset' | 'manual';
        presetId?: string;
    }): void {
        this.send({
            category: 'user_action',
            name: 'fasting.reminder-timing.saved',
            level: 'info',
            timestamp: new Date().toISOString(),
            location: this.getLocation(),
            route: this.router.url,
            buildVersion: environment.buildVersion,
            details,
        });
    }

    public recordFastingLifecycleEvent(
        name: 'session.started' | 'session.completed' | 'check-in.saved',
        details?: Record<string, unknown>,
    ): void {
        this.send({
            category: 'user_action',
            name: `fasting.${name}`,
            level: 'info',
            timestamp: new Date().toISOString(),
            location: this.getLocation(),
            route: this.router.url,
            buildVersion: environment.buildVersion,
            details,
        });
    }

    private observeRouteTimings(): void {
        this.router.events
            .pipe(
                filter(
                    event =>
                        event instanceof NavigationStart ||
                        event instanceof NavigationEnd ||
                        event instanceof NavigationCancel ||
                        event instanceof NavigationError,
                ),
            )
            .subscribe(event => {
                if (event instanceof NavigationStart) {
                    this.navigationStarts.set(event.id, this.browserPerformance.now());
                    return;
                }

                const startedAt = this.navigationStarts.get(event.id);
                if (startedAt === undefined) {
                    return;
                }

                this.navigationStarts.delete(event.id);
                const durationMs = this.browserPerformance.now() - startedAt;

                if (event instanceof NavigationEnd) {
                    if (!this.isPublicRoute(event.urlAfterRedirects)) {
                        this.recordRouteTiming(event.urlAfterRedirects, durationMs, 'success');
                    }
                    return;
                }

                if (event instanceof NavigationCancel) {
                    if (!this.isPublicRoute(event.url)) {
                        this.recordRouteTiming(event.url, durationMs, 'cancelled');
                    }
                    return;
                }

                if (!this.isPublicRoute(event.url)) {
                    this.recordRouteTiming(event.url, durationMs, 'error');
                }
            });
    }

    private observeWebVitals(entryPath: string): void {
        const entryRoute = this.normalizeRoute(entryPath);
        void this.browserPerformance.observeWebVitalsAsync(metric => {
            this.recordWebVital(metric.name.toLowerCase(), metric.value, metric.name === 'CLS' ? 'score' : 'ms', {
                metricId: metric.id,
                delta: metric.delta,
                rating: metric.rating,
                navigationType: metric.navigationType,
                entryRoute,
            });
        });
    }

    private send(event: ClientTelemetryEvent): void {
        if (environment.enableClientObservability !== true) {
            return;
        }

        this.loggingApiService
            .logEvent({
                ...event,
                ...(event.route === undefined ? {} : { route: this.normalizeRoute(event.route) }),
                ...(event.location === undefined ? {} : { location: this.normalizeUrl(event.location) }),
                sessionId: this.telemetrySession.getSessionId(),
                pageRoute: this.normalizeRoute(event.route ?? this.router.url),
            })
            .subscribe({
                error: () => {
                    // Observability failures should never affect app flow.
                },
            });
    }

    private getLocation(): string {
        return this.browserWindow.getHref() ?? '';
    }

    private normalizeUrl(url: string): string {
        try {
            const location = this.getLocation();
            return this.normalizeRoute(new URL(url, location.length > 0 ? location : 'http://localhost').pathname);
        } catch {
            return '/unknown';
        }
    }

    private normalizeRoute(route: string): string {
        const path = stripQueryAndFragment(route);
        if (path.length === 0) {
            return '/';
        }

        return path
            .split('/')
            .map(segment => (this.isDynamicRouteSegment(segment) ? NORMALIZED_ID_SEGMENT : segment))
            .join('/');
    }

    private isDynamicRouteSegment(segment: string): boolean {
        const decodedSegment = this.decodeRouteSegment(segment).toLowerCase();
        return UUID_SEGMENT_PATTERN.test(decodedSegment) || NUMERIC_SEGMENT_PATTERN.test(decodedSegment) || decodedSegment.includes('@');
    }

    private decodeRouteSegment(segment: string): string {
        try {
            return decodeURIComponent(segment);
        } catch {
            return segment;
        }
    }

    private round(value: number): number {
        return Math.round(value * DECIMAL_ROUNDING_FACTOR) / DECIMAL_ROUNDING_DIVISOR;
    }

    private isPublicRoute(url: string): boolean {
        const path = stripQueryAndFragment(url)
            .toLowerCase()
            .replace(/^\/(?:en|ru)(?=\/|$)/u, '');
        return path.length === 0 || path === '/' || path.startsWith('/auth') || path === '/privacy-policy' || PUBLIC_SEO_PATHS.has(path);
    }
}

const PUBLIC_SEO_PATHS = new Set([
    '/food-diary',
    '/calorie-counter',
    '/meal-planner',
    '/macro-tracker',
    '/intermittent-fasting',
    '/meal-tracker',
    '/weight-loss-app',
    '/dietologist-collaboration',
    '/nutrition-planner',
    '/weight-tracker',
    '/body-progress-tracker',
    '/shopping-list-for-meal-planning',
    '/nutrition-tracker',
    '/food-log',
    '/protein-tracker',
    '/meal-prep-planner',
]);
