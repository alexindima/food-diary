import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HTTP_STATUS } from 'fd-api/http-status';
import { finalize, switchMap } from 'rxjs';

import { PasskeysService } from '../../../shared/api/passkeys.service';
import { PasskeyBrowserService } from '../../../shared/auth/passkey-browser.service';
import { getNumberProperty, getRecordProperty, getStringProperty } from '../../../shared/lib/unknown-value.utils';
import type { Passkey } from '../../../shared/models/passkey.model';

@Injectable()
export class PasskeysFacade {
    private readonly api = inject(PasskeysService);
    private readonly browser = inject(PasskeyBrowserService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly lifetime = new AbortController();
    private readonly list = signal<Passkey[]>([]);
    private readonly operation = signal<'loading' | 'creating' | 'removing' | null>(null);
    public readonly visible = this.browser.canManage();
    public readonly supported = this.browser.isSupported();
    public readonly busy = computed(() => this.operation() !== null);
    public readonly creating = computed(() => this.operation() === 'creating');
    public readonly keys = this.list.asReadonly();
    public readonly message = signal<string | null>(null);
    public readonly loadFailed = signal(false);

    public constructor() {
        this.destroyRef.onDestroy(() => {
            this.lifetime.abort();
        });
    }

    public load(): void {
        if (!this.visible || this.busy()) {
            return;
        }
        this.operation.set('loading');
        this.loadFailed.set(false);
        this.api
            .list()
            .pipe(
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.operation.set(null);
                }),
            )
            .subscribe({
                next: keys => {
                    this.list.set(keys);
                },
                error: () => {
                    this.loadFailed.set(true);
                },
            });
    }

    public create(name: string, onSaved: () => void): void {
        if (!this.supported || this.busy() || this.loadFailed()) {
            return;
        }
        this.operation.set('creating');
        this.message.set(null);
        this.api
            .beginRegistration()
            .pipe(
                switchMap(async options => this.browser.registerAsync(options, this.lifetime.signal)),
                switchMap(proof => this.api.register(proof, name)),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe({
                next: () => {
                    this.operation.set(null);
                    this.message.set('USER_MANAGE.PASSKEYS.ADDED');
                    onSaved();
                    this.load();
                },
                error: (error: unknown) => {
                    this.fail(error, 'USER_MANAGE.PASSKEYS.CREATE_FAILED');
                },
            });
    }

    public remove(id: Passkey['id']): void {
        if (this.busy() || !this.list().some(key => key.id === id)) {
            return;
        }
        this.operation.set('removing');
        this.message.set(null);
        this.api
            .remove(id)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: () => {
                    this.list.update(keys => keys.filter(key => key.id !== id));
                    this.message.set('USER_MANAGE.PASSKEYS.REMOVED');
                    this.operation.set(null);
                },
                error: (error: unknown) => {
                    this.fail(error, 'USER_MANAGE.PASSKEYS.REMOVE_FAILED');
                },
            });
    }

    private fail(error: unknown, fallback: string): void {
        this.operation.set(null);
        const code = getStringProperty(getRecordProperty(error, 'error'), 'error');
        if (code === 'Authentication.PasskeyReauthenticationRequired') {
            this.message.set('USER_MANAGE.PASSKEYS.REAUTHENTICATE');
        } else if (getNumberProperty(error, 'status') === HTTP_STATUS.TooManyRequests) {
            this.message.set('FORM_ERRORS.RATE_LIMITED');
        } else if (getStringProperty(error, 'name') === 'NotAllowedError') {
            this.message.set('USER_MANAGE.PASSKEYS.CANCELLED');
        } else if (getStringProperty(error, 'name') === 'InvalidStateError') {
            this.message.set('USER_MANAGE.PASSKEYS.EXISTS');
        } else {
            this.message.set(fallback);
        }
    }
}
