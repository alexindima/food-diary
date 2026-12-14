import { inject, Service } from '@angular/core';
import { SwPush } from '@angular/service-worker';
import { firstValueFrom, from, take, timeout } from 'rxjs';

import { AuthMetadataStorageService } from '../auth/auth-metadata-storage.service';
import { getStringProperty } from '../lib/unknown-value.utils';
import { BrowserStorageService } from '../platform/browser-storage.service';
import { BrowserWindowService } from '../platform/browser-window.service';
import { PUSH_REQUEST_TIMEOUT_MS } from './push-subscription.utils';

const PUSH_BROWSER_LOCK = 'fooddiary.push.subscription';
const PUSH_OWNER_STORAGE_KEY = 'webPushSubscriptionOwner';
const PUSH_DEVICE_OPT_IN_KEY = 'webPushDeviceOptIn:';

/** Serializes changes to the browser's one subscription and its local registration marker. */
@Service()
export class BrowserPushSubscriptionService {
    private readonly swPush = inject(SwPush);
    private readonly storage = inject(BrowserStorageService);
    private readonly window = inject(BrowserWindowService);
    private readonly metadata = inject(AuthMetadataStorageService);
    private mutationQueue: Promise<void> | null = null;
    private requestPending = false;

    public isRequestPending(): boolean {
        return this.requestPending;
    }

    public async requestSubscriptionAsync(publicKey: string): Promise<PushSubscription> {
        if (this.requestPending) {
            throw new Error('A push subscription request is already pending.');
        }
        this.requestPending = true;
        try {
            return await this.swPush.requestSubscription({ serverPublicKey: publicKey });
        } finally {
            this.requestPending = false;
        }
    }

    public async readCurrentSubscriptionAsync(): Promise<PushSubscription | null> {
        return firstValueFrom(this.swPush.subscription.pipe(take(1), timeout(PUSH_REQUEST_TIMEOUT_MS)));
    }

    public async unsubscribeAsync(subscription: PushSubscription): Promise<boolean> {
        return firstValueFrom(from(subscription.unsubscribe()).pipe(timeout(PUSH_REQUEST_TIMEOUT_MS)));
    }

    public async runMutationAsync<T>(operation: () => Promise<T>): Promise<T> {
        // Serialize operations in this tab even when the browser cannot lock across tabs.
        const pending =
            this.mutationQueue === null
                ? this.window.runWithLockAsync(PUSH_BROWSER_LOCK, operation)
                : this.mutationQueue.then(async () => this.window.runWithLockAsync(PUSH_BROWSER_LOCK, operation));
        const settled = pending.then(
            () => {},
            () => {},
        );
        this.mutationQueue = settled;
        void settled.finally(() => {
            if (this.mutationQueue === settled) {
                this.mutationQueue = null;
            }
        });
        return pending;
    }

    public hasCompetingSession(owner: string | null): boolean {
        return owner === null ? this.metadata.hasPublishedSession() : this.metadata.hasForeignSession(owner);
    }

    public isDeviceOptedIn(owner: string): boolean {
        return this.storage.getItem('local', PUSH_DEVICE_OPT_IN_KEY + owner) === 'true';
    }

    public setDeviceOptIn(owner: string, enabled: boolean): void {
        this.storage.setItem('local', PUSH_DEVICE_OPT_IN_KEY + owner, String(enabled));
    }

    public rememberDeviceOptIn(owner: string): void {
        if (this.storage.getItem('local', PUSH_DEVICE_OPT_IN_KEY + owner) === null) {
            this.setDeviceOptIn(owner, true);
        }
    }

    public confirmOwner(endpoint: string, owner: string): void {
        this.storage.setJson('local', PUSH_OWNER_STORAGE_KEY, { endpoint, userId: owner });
    }

    public readOwnedEndpoint(owner: string): string | undefined {
        const marker = this.storage.getJson('local', PUSH_OWNER_STORAGE_KEY);
        return getStringProperty(marker, 'userId') === owner ? getStringProperty(marker, 'endpoint') : undefined;
    }

    public hasForeignConfirmedOwner(endpoint: string, owner: string): boolean {
        const marker = this.storage.getJson('local', PUSH_OWNER_STORAGE_KEY);
        const markerOwner = getStringProperty(marker, 'userId');
        return getStringProperty(marker, 'endpoint') === endpoint && markerOwner !== undefined && markerOwner !== owner;
    }

    public removeConfirmedOwner(endpoint: string, owner: string): void {
        if (this.readOwnedEndpoint(owner) === endpoint) {
            this.storage.removeItem('local', PUSH_OWNER_STORAGE_KEY);
        }
    }

    public forgetSubscription(endpoint: string): void {
        const marker = this.storage.getJson('local', PUSH_OWNER_STORAGE_KEY);
        if (getStringProperty(marker, 'endpoint') !== endpoint) {
            return;
        }
        const owner = getStringProperty(marker, 'userId');
        if (owner !== undefined) {
            this.rememberDeviceOptIn(owner);
        }
        this.storage.removeItem('local', PUSH_OWNER_STORAGE_KEY);
    }
}
