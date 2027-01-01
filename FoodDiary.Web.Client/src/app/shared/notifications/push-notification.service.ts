import { DOCUMENT } from '@angular/common';
import { computed, DestroyRef, effect, inject, Service, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { SwPush } from '@angular/service-worker';
import { firstValueFrom, timeout } from 'rxjs';

import { AuthService } from '../../services/auth.service';
import { SessionEventsService } from '../auth/session-events.service';
import { LocalizationService } from '../i18n/localization.service';
import { getRecordProperty, getStringProperty } from '../lib/unknown-value.utils';
import { BrowserNotificationCapabilityService } from './browser-notification-capability.service';
import { BrowserPushSubscriptionService } from './browser-push-subscription.service';
import { NotificationService } from './notification.service';
import { PushNotificationInteractionService } from './push-notification-interaction.service';
import {
    getSubscriptionPublicKey,
    isSubscriptionOwnerConflict,
    mapPushSubscription,
    PUSH_REQUEST_TIMEOUT_MS,
    subscriptionUsesPublicKey,
} from './push-subscription.utils';

export type PushNotificationEnableResult = 'subscribed' | 'already-subscribed' | 'unsupported' | 'blocked' | 'unavailable';

type PushSession = {
    browser: BrowserPushSubscriptionService;
    version: number;
    owner: string;
    token: string;
    localInvalidationVersion: number;
};

type PushBrowserSession = PushSession | { browser: BrowserPushSubscriptionService; owner: null };

type OwnedPushSubscription = {
    subscription: PushSubscription | null;
    revoked: boolean;
};

function samePushRegistration(first: PushSubscription, second: PushSubscription): boolean {
    if (first.endpoint !== second.endpoint || first.expirationTime !== second.expirationTime) {
        return false;
    }
    const left = first.toJSON().keys;
    const right = second.toJSON().keys;
    return left?.['p256dh'] === right?.['p256dh'] && left?.['auth'] === right?.['auth'];
}

@Service()
export class PushNotificationService {
    private readonly swPush = inject(SwPush);
    private readonly authService = inject(AuthService);
    private readonly localizationService = inject(LocalizationService);
    private readonly notificationService = inject(NotificationService);
    private readonly router = inject(Router);
    private readonly destroyRef = inject(DestroyRef);
    private readonly browserNotifications = inject(BrowserNotificationCapabilityService);
    private readonly document = inject(DOCUMENT);
    private readonly sessionEvents = inject(SessionEventsService);
    private readonly browserContext = this.swPush.isEnabled ? inject(BrowserPushSubscriptionService) : null;
    private readonly supportedBrowser = signal(this.browserContext);
    private sessionVersion = 0;
    private sessionEnding = false;
    private sessionOwner = this.readSessionOwner();
    private lastSession: PushSession | null = null;
    private currentSubscription: PushSubscription | null = null;
    private subscriptionObserved = false;
    private readonly pendingDiscoveryRevocations = new Map<string, PushSession>();
    private readonly knownSubscriptions = new Map<string, PushSubscription>();
    private readonly pendingUpserts = new Set<Promise<void>>();
    private sessionCleanup: Promise<void> | null = null;
    private disconnectedSnapshot: { endpoint: string; revision: string; sessionVersion: number } | null = null;
    private pendingDeviceRemoval: { endpoint: string; sessionVersion: number } | null = null;
    private localSessionInvalidated = this.sessionEvents.isLocalSessionInvalidated;
    private locallyInvalidatedSession: PushSession | null = null;
    private localInvalidationVersion = 0;

    public readonly canCheckBrowserSubscription = this.browserContext !== null;
    public readonly isSupported = computed(() => this.supportedBrowser() !== null);
    public readonly isSubscribed = signal(false);
    public readonly isBusy = signal(false);
    public readonly currentSubscriptionEndpoint = signal<string | null>(null);

    public constructor() {
        const browser = this.browserContext;
        if (browser === null) {
            return;
        }
        const interactions = inject(PushNotificationInteractionService);
        this.observeBrowserResume(browser);

        const unregisterCleanup = this.sessionEvents.registerSessionEndCleanup(async () => this.endSessionAsync(browser));
        this.destroyRef.onDestroy(unregisterCleanup);
        this.sessionEvents.authenticated$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
            if (!this.authService.isImpersonating() && this.knownSubscriptions.size > 0) {
                void this.endSessionAsync(browser);
            }
            this.sessionVersion++;
            this.disconnectedSnapshot = null;
            this.localSessionInvalidated = false;
            this.locallyInvalidatedSession = null;
            this.sessionEnding = false;
            if (this.authService.isImpersonating()) {
                this.currentSubscription = null;
                this.knownSubscriptions.clear();
            }
            this.isBusy.set(false);
            this.setSubscriptionState(null);
            void this.syncExistingSubscriptionAsync(browser);
        });
        this.sessionEvents.sessionEnded$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
            if (this.sessionEvents.isLocalSessionInvalidated) {
                this.invalidateLocalSession(browser);
            } else {
                void this.endSessionAsync(browser);
            }
        });
        this.sessionEvents.localSessionInvalidating$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
            this.invalidateLocalSession(browser);
        });

        this.swPush.subscription.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: subscription => {
                this.observeSubscription(subscription, browser);
            },
            error: () => {
                this.supportedBrowser.set(null);
                this.setSubscriptionState(null);
            },
        });

        this.swPush.pushSubscriptionChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(change => {
            void this.syncSubscriptionChangeAsync(change.oldSubscription, change.newSubscription, browser);
        });

        this.swPush.notificationClicks.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(event => {
            // Angular broadcasts the click to every window after the worker has handled the selected action.
            // Only the foreground tab may navigate a legacy notification without a worker action.
            const data: unknown = event.notification.data;
            const actions = getRecordProperty(data, 'onActionClick');
            const actionName = getStringProperty(event, 'action') ?? '';
            const action = getRecordProperty(actions, actionName === '' ? 'default' : actionName);
            const targetUrl = getStringProperty(data, 'targetUrl') ?? getStringProperty(data, 'url');
            if (
                targetUrl !== undefined &&
                targetUrl.length > 0 &&
                getStringProperty(action, 'operation') === undefined &&
                this.document.hasFocus()
            ) {
                void this.router.navigateByUrl(this.browserNotifications.toAppUrl(targetUrl));
            }

            if (!interactions.recordClick(event.notification)) {
                this.notificationService.notifyNotificationsChanged();
            }
        });

        effect(() => {
            const owner = this.synchronizeSessionOwner();
            if (owner === null || this.sessionEnding) {
                this.setSubscriptionState(null);
                return;
            }

            untracked(() => {
                void this.syncExistingSubscriptionAsync(browser);
            });
        });
    }

    private observeBrowserResume(browser: BrowserPushSubscriptionService): void {
        const resume = (): void => {
            if (this.document.visibilityState === 'visible') {
                void this.syncExistingSubscriptionAsync(browser);
            }
        };
        this.document.addEventListener('visibilitychange', resume);
        this.document.defaultView?.addEventListener('focus', resume);
        this.document.defaultView?.addEventListener('online', resume);
        this.destroyRef.onDestroy(() => {
            this.document.removeEventListener('visibilitychange', resume);
            this.document.defaultView?.removeEventListener('focus', resume);
            this.document.defaultView?.removeEventListener('online', resume);
        });
    }

    private observeSubscription(subscription: PushSubscription | null, browser: BrowserPushSubscriptionService): void {
        this.subscriptionObserved = true;
        if (this.authService.isImpersonating()) {
            this.setSubscriptionState(null);
            return;
        }
        if (this.finishPendingDiscovery(subscription, browser)) {
            return;
        }
        if (this.observeInvalidatedSubscription(subscription)) {
            return;
        }
        this.currentSubscription = subscription;
        if (subscription !== null) {
            this.knownSubscriptions.set(subscription.endpoint, subscription);
        }
        if (this.captureSession(browser) === null) {
            this.setSubscriptionState(null);
            if (subscription !== null && this.sessionCleanup === null) {
                void this.revokeBrowserSubscriptionAsync(subscription, { browser, owner: null });
            }
            return;
        }
        if (subscription === null) {
            this.setSubscriptionState(null);
        }
    }

    private observeInvalidatedSubscription(subscription: PushSubscription | null): boolean {
        if (!this.localSessionInvalidated) {
            return false;
        }
        if (subscription !== null && this.locallyInvalidatedSession !== null) {
            void this.revokeSubscriptionsAsync(new Map([[subscription.endpoint, subscription]]), this.locallyInvalidatedSession);
        }
        this.setSubscriptionState(null);
        return true;
    }

    private finishPendingDiscovery(subscription: PushSubscription | null, browser: BrowserPushSubscriptionService): boolean {
        const previousOwners = [...this.pendingDiscoveryRevocations.values()];
        this.pendingDiscoveryRevocations.clear();
        if (subscription !== null && previousOwners.length > 0) {
            if (this.sessionCleanup === null) {
                void this.trackSessionCleanupAsync(
                    browser,
                    Promise.allSettled(
                        previousOwners.map(async session =>
                            this.revokeSubscriptionsAsync(new Map([[subscription.endpoint, subscription]]), session),
                        ),
                    ).then(() => {}),
                );
            }
            this.setSubscriptionState(null);
            return true;
        }
        return false;
    }

    public async ensureSubscriptionAsync(): Promise<PushNotificationEnableResult> {
        const browser = this.supportedBrowser();
        if (browser === null) {
            return 'unsupported';
        }

        if (this.isBusy() || browser.isRequestPending()) {
            return this.isSubscribed() ? 'already-subscribed' : 'unavailable';
        }

        const session = this.captureSession(browser);
        if (session === null) {
            return 'unavailable';
        }

        this.isBusy.set(true);

        try {
            const result = await this.ensureSubscriptionForSessionAsync(session);
            this.rememberEnabledDevice(result, session);
            return result;
        } catch {
            if (this.browserNotifications.isPermissionDenied()) {
                return 'blocked';
            }

            return 'unavailable';
        } finally {
            if (this.isCurrentSession(session)) {
                this.isBusy.set(false);
            }
        }
    }

    private rememberEnabledDevice(result: PushNotificationEnableResult, session: PushSession): void {
        if (this.isCurrentSession(session) && (result === 'subscribed' || result === 'already-subscribed')) {
            session.browser.setDeviceOptIn(session.owner, true);
        }
    }

    private async ensureSubscriptionForSessionAsync(
        session: PushSession,
        allowPermissionPrompt = true,
    ): Promise<PushNotificationEnableResult> {
        const { subscription: current } = await this.readOwnedSubscriptionAsync(session);
        if (!this.isCurrentSession(session)) {
            return 'unavailable';
        }
        if (current !== null) {
            const replaced = await this.synchronizeExistingSubscriptionAsync(current, session, allowPermissionPrompt);
            if (!this.isCurrentSession(session)) {
                return 'unavailable';
            }
            return replaced ? 'subscribed' : 'already-subscribed';
        }

        const configuration = await firstValueFrom(this.notificationService.getWebPushConfiguration());
        if (!this.isCurrentSession(session)) {
            return 'unavailable';
        }
        const publicKey = getSubscriptionPublicKey(configuration);
        if (publicKey === null) {
            return 'unavailable';
        }
        if (this.browserNotifications.isPermissionDenied()) {
            return 'blocked';
        }

        const subscription = await this.requestSubscriptionForSessionAsync(publicKey, session, allowPermissionPrompt);
        await this.upsertSubscriptionAsync(subscription, session);
        return this.isCurrentSession(session) ? 'subscribed' : 'unavailable';
    }

    private async syncExistingSubscriptionAsync(browser: BrowserPushSubscriptionService): Promise<void> {
        if (browser.isRequestPending()) {
            return;
        }
        const session = this.captureSession(browser);
        if (session === null) {
            return;
        }
        try {
            const { subscription } = await this.readOwnedSubscriptionAsync(session);
            if (!this.isCurrentSession(session)) {
                return;
            }
            this.currentSubscription = subscription;

            if (subscription === null) {
                this.setSubscriptionState(null);
                await this.restoreDeviceSubscriptionAsync(session);
                return;
            }

            await this.synchronizeExistingSubscriptionAsync(subscription, session, false);
        } catch {
            if (this.isCurrentSession(session)) {
                this.setSubscriptionState(null);
            }
        }
    }

    private async restoreDeviceSubscriptionAsync(session: PushSession): Promise<void> {
        if (this.isBusy() || this.browserNotifications.getPermission() !== 'granted' || !session.browser.isDeviceOptedIn(session.owner)) {
            return;
        }
        this.isBusy.set(true);
        try {
            const preferences = await firstValueFrom(
                this.notificationService.getNotificationPreferences().pipe(timeout(PUSH_REQUEST_TIMEOUT_MS)),
            );
            if (preferences.pushNotificationsEnabled && this.isCurrentSession(session) && session.browser.isDeviceOptedIn(session.owner)) {
                await this.ensureSubscriptionForSessionAsync(session, false);
            }
        } finally {
            if (this.isCurrentSession(session)) {
                this.isBusy.set(false);
            }
        }
    }

    private async syncSubscriptionChangeAsync(
        oldSubscription: PushSubscription | null,
        newSubscription: PushSubscription | null,
        browser: BrowserPushSubscriptionService,
    ): Promise<void> {
        const session = this.captureSession(browser);
        if (session === null) {
            await this.handleUnauthenticatedSubscriptionChangeAsync(oldSubscription, newSubscription, browser);
            return;
        }
        try {
            const { subscription: current, revoked } = await this.readRenewedSubscriptionAsync(oldSubscription, newSubscription, session);
            this.requireCurrentSession(session);
            if (oldSubscription !== null && !(await this.prepareRenewalAsync(oldSubscription, current, session))) {
                return;
            }

            if (revoked) {
                await this.restoreDeviceSubscriptionAsync(session);
                return;
            }

            if (current !== null) {
                await this.upsertSubscriptionAsync(current, session);
            } else if (this.isCurrentSession(session)) {
                this.setSubscriptionState(null);
            }
        } catch {
            if (this.isCurrentSession(session)) {
                this.setSubscriptionState(null);
            }
        }
    }

    private async prepareRenewalAsync(
        previous: PushSubscription,
        current: PushSubscription | null,
        session: PushSession,
    ): Promise<boolean> {
        if (current?.endpoint === previous.endpoint) {
            const latest = await session.browser.readCurrentSubscriptionAsync();
            this.requireCurrentSession(session);
            return latest !== null && samePushRegistration(current, latest);
        }

        await firstValueFrom(this.notificationService.removeWebPushSubscription(previous.endpoint));
        if (this.isCurrentSession(session)) {
            this.forgetSubscription(previous, session.browser);
        }
        return true;
    }

    private async readRenewedSubscriptionAsync(
        oldSubscription: PushSubscription | null,
        newSubscription: PushSubscription | null,
        session: PushSession,
    ): Promise<OwnedPushSubscription> {
        if (
            newSubscription === null ||
            (oldSubscription !== null && session.browser.readOwnedEndpoint(session.owner) === oldSubscription.endpoint)
        ) {
            return { subscription: newSubscription, revoked: false };
        }
        return this.readOwnedSubscriptionAsync(session);
    }

    private async handleUnauthenticatedSubscriptionChangeAsync(
        oldSubscription: PushSubscription | null,
        newSubscription: PushSubscription | null,
        browser: BrowserPushSubscriptionService,
    ): Promise<void> {
        if (this.localSessionInvalidated && this.locallyInvalidatedSession !== null) {
            const subscriptions = [oldSubscription, newSubscription].filter(value => value !== null);
            await this.revokeSubscriptionsAsync(
                new Map(subscriptions.map(value => [value.endpoint, value])),
                this.locallyInvalidatedSession,
            );
        } else if (newSubscription !== null && !this.localSessionInvalidated) {
            await this.revokeBrowserSubscriptionAsync(newSubscription, { browser, owner: null });
        }
    }

    public async removeSubscriptionAsync(endpoint: string, expectedRevision?: string): Promise<boolean> {
        const browser = this.browserContext;
        if (browser === null || endpoint.length === 0 || this.isBusy()) {
            return false;
        }

        const session = this.captureSession(browser);
        if (session === null) {
            return false;
        }

        const removal = { endpoint, sessionVersion: session.version };
        this.pendingDeviceRemoval = removal;
        this.isBusy.set(true);

        try {
            const current = await session.browser.readCurrentSubscriptionAsync();
            if (!this.isCurrentSession(session)) {
                return false;
            }
            return await this.removeEndpointAsync(endpoint, current, session, expectedRevision);
        } catch {
            return false;
        } finally {
            if (this.pendingDeviceRemoval === removal) {
                this.pendingDeviceRemoval = null;
            }
            if (this.isCurrentSession(session)) {
                this.isBusy.set(false);
            }
        }
    }

    private isDeviceRemovalPending(endpoint: string, session: PushSession): boolean {
        return this.pendingDeviceRemoval?.endpoint === endpoint && this.pendingDeviceRemoval.sessionVersion === session.version;
    }

    private async removeEndpointAsync(
        endpoint: string,
        current: PushSubscription | null,
        session: PushSession,
        expectedRevision?: string,
    ): Promise<boolean> {
        if (current?.endpoint === endpoint) {
            if (!(await this.disconnectDisplayedDeviceAsync(current, session, expectedRevision))) {
                return false;
            }
        }
        if (!this.isCurrentSession(session)) {
            return false;
        }
        const deletion =
            expectedRevision === undefined
                ? this.notificationService.removeWebPushSubscription(endpoint)
                : this.notificationService.removeWebPushSubscription(endpoint, undefined, expectedRevision);
        await firstValueFrom(deletion);
        if (this.isCurrentSession(session) && session.browser.readOwnedEndpoint(session.owner) === endpoint) {
            this.disconnectedSnapshot = null;
            await this.forgetRemovedDeviceAsync(endpoint, session);
        }
        return true;
    }

    private async disconnectDisplayedDeviceAsync(
        current: PushSubscription,
        session: PushSession,
        expectedRevision?: string,
    ): Promise<boolean> {
        const { endpoint } = current;
        if (expectedRevision !== undefined) {
            // Never unsubscribe a replacement device from a stale profile screen.
            const devices = await firstValueFrom(this.notificationService.getWebPushSubscriptions().pipe(timeout(PUSH_REQUEST_TIMEOUT_MS)));
            this.requireCurrentSession(session);
            if (!devices.some(device => device.endpoint === endpoint && device.revision === expectedRevision)) {
                return false;
            }
        }
        if (!(await this.disconnectCurrentDeviceAsync(current, session))) {
            return false;
        }
        if (expectedRevision !== undefined && this.isCurrentSession(session)) {
            // If DELETE times out after native unsubscribe, resume with exactly this snapshot.
            this.disconnectedSnapshot = { endpoint, revision: expectedRevision, sessionVersion: session.version };
        }
        return true;
    }

    private async disconnectCurrentDeviceAsync(subscription: PushSubscription, session: PushSession): Promise<boolean> {
        session.browser.setDeviceOptIn(session.owner, false);
        const disconnected = await this.revokeBrowserSubscriptionAsync(subscription, session, () => {
            if (!this.isCurrentSession(session) || !this.canRevokeBrowserSubscription(subscription, session)) {
                return false;
            }
            this.clearRemovedDeviceState(subscription.endpoint);
            return true;
        });
        if (disconnected) {
            // A registration already sent for the disconnected browser must settle before its removal.
            await Promise.allSettled(this.pendingUpserts);
        }
        return disconnected;
    }

    private async forgetRemovedDeviceAsync(endpoint: string, session: PushSession): Promise<void> {
        await session.browser
            .runMutationAsync(async () => {
                const current = await session.browser.readCurrentSubscriptionAsync();
                if (current?.endpoint !== endpoint && this.isCurrentSession(session)) {
                    session.browser.removeConfirmedOwner(endpoint, session.owner);
                }
            })
            .catch(() => {
                // The server already removed the endpoint. Keep its marker available for later reconciliation.
            });
    }

    private async synchronizeExistingSubscriptionAsync(
        subscription: PushSubscription,
        session: PushSession,
        allowPermissionPrompt = true,
    ): Promise<boolean> {
        const { endpoint } = subscription;
        if (this.isDeviceRemovalPending(endpoint, session)) {
            return false;
        }
        this.knownSubscriptions.set(endpoint, subscription);
        const { publicKey, configurationRead } = await this.readExistingSubscriptionKeyAsync();
        // A failed configuration read still uses the established cleanup path for an old session.
        if (this.isCurrentSession(session) ? this.isExistingSubscriptionRemoved(endpoint, session) : configurationRead) {
            return false;
        }

        if (publicKey === null || subscriptionUsesPublicKey(subscription, publicKey)) {
            return this.upsertOrReplaceForeignSubscriptionAsync(subscription, session, publicKey, allowPermissionPrompt);
        }

        this.setSubscriptionState(null);
        if (!(await this.revokeBrowserSubscriptionAsync(subscription, session))) {
            throw new Error('The previous push subscription could not be revoked.');
        }
        await firstValueFrom(this.notificationService.removeWebPushSubscription(subscription.endpoint));
        if (!this.isCurrentSession(session)) {
            return false;
        }
        const replacement = await this.requestSubscriptionForSessionAsync(publicKey, session, allowPermissionPrompt);
        await this.upsertSubscriptionAsync(replacement, session);
        return true;
    }

    private async readExistingSubscriptionKeyAsync(): Promise<{ publicKey: string | null; configurationRead: boolean }> {
        try {
            const configuration = await firstValueFrom(this.notificationService.getWebPushConfiguration());
            return { publicKey: getSubscriptionPublicKey(configuration), configurationRead: true };
        } catch {
            return { publicKey: null, configurationRead: false };
        }
    }

    private isExistingSubscriptionRemoved(endpoint: string, session: PushSession): boolean {
        return this.isDeviceRemovalPending(endpoint, session) || !this.knownSubscriptions.has(endpoint);
    }

    private async upsertOrReplaceForeignSubscriptionAsync(
        subscription: PushSubscription,
        session: PushSession,
        publicKey: string | null,
        allowPermissionPrompt = true,
    ): Promise<boolean> {
        let failure: unknown;
        try {
            await this.upsertSubscriptionAsync(subscription, session);
            return false;
        } catch (error: unknown) {
            failure = error;
        }
        if (
            !this.isCurrentSession(session) ||
            this.isExistingSubscriptionRemoved(subscription.endpoint, session) ||
            !isSubscriptionOwnerConflict(failure)
        ) {
            throw failure;
        }

        // The current owner received an explicit rejection for this endpoint.
        // Rotating that browser subscription stops delivery for its prior owner.
        this.setSubscriptionState(null);
        if (!(await this.revokeBrowserSubscriptionAsync(subscription, session))) {
            throw failure;
        }
        if (!this.isCurrentSession(session)) {
            return false;
        }
        this.knownSubscriptions.delete(subscription.endpoint);
        this.currentSubscription = null;
        if (publicKey === null) {
            throw new Error('A replacement push subscription requires the server public key.');
        }
        const replacement = await this.requestSubscriptionForSessionAsync(publicKey, session, allowPermissionPrompt);
        await this.upsertSubscriptionAsync(replacement, session);
        return true;
    }

    private clearRemovedDeviceState(endpoint: string): void {
        this.knownSubscriptions.delete(endpoint);
        if (this.currentSubscription?.endpoint === endpoint) {
            this.currentSubscription = null;
        }
        if (this.currentSubscriptionEndpoint() === endpoint) {
            this.setSubscriptionState(null);
        }
    }

    private forgetSubscription(subscription: PushSubscription, browser: BrowserPushSubscriptionService): void {
        browser.forgetSubscription(subscription.endpoint);
        this.knownSubscriptions.delete(subscription.endpoint);
        if (this.currentSubscription?.endpoint === subscription.endpoint) {
            this.currentSubscription = null;
            this.setSubscriptionState(null);
        }
    }

    private async readOwnedSubscriptionAsync(session: PushSession): Promise<OwnedPushSubscription> {
        return session.browser.runMutationAsync(async () => {
            this.requireCurrentSession(session);
            const subscription = await session.browser.readCurrentSubscriptionAsync();
            this.requireCurrentSession(session);
            this.supportedBrowser.set(session.browser);
            if (subscription === null) {
                await this.removeMissingOwnedSubscriptionAsync(session);
                return { subscription: null, revoked: false };
            }
            const confirmedOwner = session.browser.readOwnedEndpoint(session.owner) === subscription.endpoint;
            if (confirmedOwner && !this.browserNotifications.isPermissionDenied()) {
                session.browser.rememberDeviceOptIn(session.owner);
                return { subscription, revoked: false };
            }
            // Stop a foreign or revoked endpoint before reconciling its server registration.
            const removed = await session.browser.unsubscribeAsync(subscription);
            if (!removed) {
                throw new Error('The previous push subscription could not be revoked.');
            }
            this.requireCurrentSession(session);
            if (confirmedOwner) {
                await firstValueFrom(
                    this.notificationService.removeWebPushSubscription(subscription.endpoint).pipe(timeout(PUSH_REQUEST_TIMEOUT_MS)),
                );
                this.requireCurrentSession(session);
            }
            this.forgetSubscription(subscription, session.browser);
            this.requireCurrentSession(session);
            return { subscription: null, revoked: !confirmedOwner };
        });
    }

    private requireCurrentSession(session: PushSession): void {
        if (!this.isCurrentSession(session)) {
            throw new Error('The push session has changed.');
        }
    }

    private async removeMissingOwnedSubscriptionAsync(session: PushSession): Promise<void> {
        const endpoint = session.browser.readOwnedEndpoint(session.owner);
        if (endpoint === undefined || endpoint.length === 0 || this.isDeviceRemovalPending(endpoint, session)) {
            return;
        }

        this.requireCurrentSession(session);
        const snapshot = this.disconnectedSnapshot;
        const deletion =
            snapshot?.endpoint === endpoint && snapshot.sessionVersion === session.version
                ? this.notificationService.removeWebPushSubscription(endpoint, undefined, snapshot.revision)
                : this.notificationService.removeWebPushSubscription(endpoint);
        await firstValueFrom(deletion.pipe(timeout(PUSH_REQUEST_TIMEOUT_MS)));
        this.requireCurrentSession(session);
        this.disconnectedSnapshot = null;
        session.browser.removeConfirmedOwner(endpoint, session.owner);
        this.knownSubscriptions.delete(endpoint);
    }

    private async requestSubscriptionForSessionAsync(
        publicKey: string,
        session: PushSession,
        allowPermissionPrompt = true,
    ): Promise<PushSubscription> {
        const request = await session.browser.runMutationAsync<{ subscription: PushSubscription } | { pending: Promise<PushSubscription> }>(
            async () => {
                this.requireCurrentSession(session);
                const current = await session.browser.readCurrentSubscriptionAsync();
                this.requireCurrentSession(session);
                if (current !== null) {
                    if (session.browser.readOwnedEndpoint(session.owner) === current.endpoint) {
                        return { subscription: current };
                    }
                    if (!(await session.browser.unsubscribeAsync(current))) {
                        throw new Error('The previous push subscription could not be revoked.');
                    }
                    this.forgetSubscription(current, session.browser);
                    this.requireCurrentSession(session);
                }
                // Release the browser lock while permission is pending. A later
                // result must still pass the session and endpoint checks below.
                if (!allowPermissionPrompt && this.browserNotifications.getPermission() !== 'granted') {
                    throw new Error('Automatic push restoration requires existing notification permission.');
                }
                return { pending: session.browser.requestSubscriptionAsync(publicKey) };
            },
        );
        return 'subscription' in request ? request.subscription : request.pending;
    }

    private async revokeBrowserSubscriptionAsync(
        subscription: PushSubscription,
        session: PushBrowserSession,
        onExplicitAbsence?: () => boolean,
    ): Promise<boolean> {
        return session.browser
            .runMutationAsync(async () => {
                if (!this.canRevokeBrowserSubscription(subscription, session)) {
                    return false;
                }
                const current = await session.browser.readCurrentSubscriptionAsync();
                if (current === null) {
                    return onExplicitAbsence?.() ?? false;
                }
                if (!samePushRegistration(current, subscription) || !this.canRevokeBrowserSubscription(current, session)) {
                    return false;
                }
                const removed = await session.browser.unsubscribeAsync(current);
                if (!removed) {
                    return this.confirmExplicitSubscriptionAbsenceAsync(session.browser, onExplicitAbsence);
                }
                if (onExplicitAbsence === undefined) {
                    this.forgetSubscription(current, session.browser);
                } else {
                    // Keep the owner marker for same-account reconciliation until DELETE succeeds.
                    this.clearRemovedDeviceState(current.endpoint);
                }
                return true;
            })
            .catch(() => false);
    }

    private async confirmExplicitSubscriptionAbsenceAsync(
        browser: BrowserPushSubscriptionService,
        onExplicitAbsence: (() => boolean) | undefined,
    ): Promise<boolean> {
        // Native unsubscribe returns false if the subscription was already deactivated.
        return onExplicitAbsence !== undefined && (await browser.readCurrentSubscriptionAsync()) === null && onExplicitAbsence();
    }

    private canRevokeBrowserSubscription(subscription: PushSubscription, session: PushBrowserSession): boolean {
        if (this.authService.isImpersonating() || this.localSessionInvalidated) {
            return false;
        }
        if (session.owner === null) {
            return this.readSessionOwner() === null && !session.browser.hasCompetingSession(null);
        }
        return (
            session.localInvalidationVersion === this.localInvalidationVersion &&
            !session.browser.hasCompetingSession(session.owner) &&
            !session.browser.hasForeignConfirmedOwner(subscription.endpoint, session.owner)
        );
    }

    private async upsertSubscriptionAsync(subscription: PushSubscription, session: PushSession): Promise<void> {
        if (!this.isCurrentSession(session)) {
            if (session.localInvalidationVersion === this.localInvalidationVersion) {
                await this.revokeBrowserSubscriptionAsync(subscription, session);
            } else {
                await this.revokeSubscriptionsAsync(new Map([[subscription.endpoint, subscription]]), session);
            }
            return;
        }
        this.currentSubscription = subscription;
        this.knownSubscriptions.set(subscription.endpoint, subscription);
        const request = mapPushSubscription(
            subscription,
            this.localizationService.getCurrentLanguage(),
            this.browserNotifications.getUserAgent(),
        );
        const pending = firstValueFrom(this.notificationService.upsertWebPushSubscription(request).pipe(timeout(PUSH_REQUEST_TIMEOUT_MS)));
        this.pendingUpserts.add(pending);
        try {
            await pending;
            if (this.isCurrentSession(session)) {
                await session.browser.runMutationAsync(async () => {
                    this.requireCurrentSession(session);
                    const current = await session.browser.readCurrentSubscriptionAsync();
                    this.requireCurrentSession(session);
                    if (current === null || !samePushRegistration(current, subscription)) {
                        throw new Error('The browser push subscription has changed.');
                    }
                    session.browser.confirmOwner(subscription.endpoint, session.owner);
                    this.disconnectedSnapshot = null;
                    this.setSubscriptionState(subscription);
                });
            } else if (this.sessionCleanup === null) {
                await this.revokeSubscriptionsAsync(new Map([[subscription.endpoint, subscription]]), session);
            }
        } finally {
            this.pendingUpserts.delete(pending);
        }
    }

    private readSessionOwner(): string | null {
        return this.authService.isAuthenticated() && !this.authService.isImpersonating() ? this.authService.getUserId() : null;
    }

    private synchronizeSessionOwner(): string | null {
        const owner = this.readSessionOwner();
        if (owner !== this.sessionOwner) {
            this.sessionOwner = owner;
            this.sessionVersion++;
            this.disconnectedSnapshot = null;
        }
        return owner;
    }

    private captureSession(browser: BrowserPushSubscriptionService): PushSession | null {
        const owner = this.synchronizeSessionOwner();
        const token = this.authService.getSessionKey();
        if (
            owner === null ||
            token === null ||
            this.sessionEnding ||
            this.sessionCleanup !== null ||
            this.pendingDiscoveryRevocations.size > 0
        ) {
            return null;
        }
        const session = { browser, version: this.sessionVersion, owner, token, localInvalidationVersion: this.localInvalidationVersion };
        this.lastSession = session;
        return session;
    }

    private isCurrentSession(session: PushSession): boolean {
        return (
            !this.sessionEnding &&
            session.version === this.sessionVersion &&
            session.owner === this.readSessionOwner() &&
            !session.browser.hasCompetingSession(session.owner)
        );
    }

    private async endSessionAsync(browser: BrowserPushSubscriptionService): Promise<void> {
        if (this.localSessionInvalidated || this.authService.isImpersonating()) {
            return;
        }
        if (this.sessionCleanup !== null) {
            return this.sessionCleanup;
        }
        if (this.sessionEnding) {
            return;
        }
        const session: PushBrowserSession = this.captureSession(browser) ?? this.lastSession ?? { browser, owner: null };
        this.lastSession = null;
        this.sessionEnding = true;
        this.sessionVersion++;
        this.disconnectedSnapshot = null;
        this.isBusy.set(false);
        this.setSubscriptionState(null);
        const subscriptions = this.snapshotSubscriptions();
        this.knownSubscriptions.clear();
        this.currentSubscription = null;
        const cleanup = this.revokeSessionSubscriptionsAsync(subscriptions, session);
        return this.trackSessionCleanupAsync(browser, cleanup);
    }

    private snapshotSubscriptions(): Map<string, PushSubscription> {
        const subscriptions = new Map(this.knownSubscriptions);
        if (this.currentSubscription !== null) {
            subscriptions.set(this.currentSubscription.endpoint, this.currentSubscription);
        }
        return subscriptions;
    }

    private async revokeSessionSubscriptionsAsync(
        subscriptions: Map<string, PushSubscription>,
        session: PushBrowserSession,
    ): Promise<void> {
        if (session.owner !== null && !this.subscriptionObserved) {
            this.pendingDiscoveryRevocations.set(session.owner, session);
        }
        const discovered = await this.discoverSubscriptionAsync(session.browser);
        if (discovered !== null) {
            subscriptions.set(discovered.endpoint, discovered);
        }
        await this.revokeSubscriptionsAsync(subscriptions, session);
    }

    private async discoverSubscriptionAsync(browser: BrowserPushSubscriptionService): Promise<PushSubscription | null> {
        if (this.subscriptionObserved) {
            return null;
        }
        return browser.readCurrentSubscriptionAsync().catch(() => null);
    }

    private async revokeSubscriptionsAsync(subscriptions: Map<string, PushSubscription>, session: PushBrowserSession): Promise<void> {
        // Browser revocation runs even offline. Wait for already-sent registrations
        // before deleting their server records, always using their original owner.
        const unsubscribe = Promise.allSettled(
            [...subscriptions.values()].map(async subscription => this.revokeBrowserSubscriptionAsync(subscription, session)),
        );
        const upserts = Promise.allSettled(this.pendingUpserts);
        await Promise.allSettled([unsubscribe, upserts]);
        if (session.owner !== null) {
            await Promise.allSettled(
                [...subscriptions.keys()].map(async endpoint =>
                    firstValueFrom(
                        this.notificationService.removeWebPushSubscription(endpoint, session.token).pipe(timeout(PUSH_REQUEST_TIMEOUT_MS)),
                    ),
                ),
            );
        }
    }

    private setSubscriptionState(subscription: PushSubscription | null): void {
        this.isSubscribed.set(subscription !== null);
        this.currentSubscriptionEndpoint.set(subscription?.endpoint ?? null);
    }

    private invalidateLocalSession(browser: BrowserPushSubscriptionService): void {
        if (this.localSessionInvalidated) {
            return;
        }
        const owner = this.readSessionOwner();
        const token = this.authService.getSessionKey();
        const session =
            owner !== null && token !== null
                ? { browser, version: this.sessionVersion, owner, token, localInvalidationVersion: this.localInvalidationVersion }
                : this.lastSession;
        const subscriptions = this.snapshotSubscriptions();
        this.localSessionInvalidated = true;
        this.locallyInvalidatedSession = session;
        this.localInvalidationVersion++;
        this.sessionVersion++;
        this.disconnectedSnapshot = null;
        this.sessionEnding = true;
        this.lastSession = null;
        this.currentSubscription = null;
        this.knownSubscriptions.clear();
        this.isBusy.set(false);
        this.setSubscriptionState(null);
        if (session !== null) {
            const pendingCleanup = this.sessionCleanup;
            const cleanup = this.revokeSessionSubscriptionsAsync(subscriptions, session);
            void this.trackSessionCleanupAsync(
                browser,
                Promise.allSettled([pendingCleanup, cleanup]).then(() => {}),
            );
        }
    }

    private async trackSessionCleanupAsync(browser: BrowserPushSubscriptionService, cleanup: Promise<void>): Promise<void> {
        const tracked = cleanup.finally(() => {
            if (this.sessionCleanup === tracked) {
                this.sessionCleanup = null;
                if (
                    !this.destroyRef.destroyed &&
                    !this.sessionEnding &&
                    !this.localSessionInvalidated &&
                    this.readSessionOwner() !== null
                ) {
                    void this.syncExistingSubscriptionAsync(browser);
                }
            }
        });
        this.sessionCleanup = tracked;
        await tracked;
    }
}
