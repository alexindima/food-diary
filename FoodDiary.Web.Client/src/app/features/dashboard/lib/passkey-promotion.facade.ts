import { DestroyRef, effect, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { filter, type Subscription, switchMap } from 'rxjs';

import { PasskeysService } from '../../../shared/api/passkeys.service';
import { PasskeyBrowserService } from '../../../shared/auth/passkey-browser.service';
import { PasskeyOfferService } from '../../../shared/auth/passkey-offer.service';
import { getRecordProperty, getStringProperty } from '../../../shared/lib/unknown-value.utils';
import { PwaInstallPromotionService } from '../../../shared/service-worker/pwa-install-promotion.service';

type PromotionStatus = 'hidden' | 'ready' | 'creating' | 'success' | 'cancelled' | 'error';

@Injectable()
export class PasskeyPromotionFacade {
    private readonly offer = inject(PasskeyOfferService);
    private readonly browser = inject(PasskeyBrowserService);
    private readonly api = inject(PasskeysService);
    private readonly install = inject(PwaInstallPromotionService);
    private readonly translate = inject(TranslateService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly state = signal<PromotionStatus>('hidden');
    private registration?: Subscription;
    public readonly status = this.state.asReadonly();

    public constructor() {
        effect(onCleanup => {
            const candidate = this.offer.candidate();
            this.state.set('hidden');
            if (candidate === null) {
                return;
            }
            if (!this.browser.isSupported() || Date.now() >= candidate.expiresAt) {
                this.offer.clear();
                return;
            }
            const check = this.api
                .list()
                .pipe(takeUntilDestroyed(this.destroyRef))
                .subscribe({
                    next: keys => {
                        if (this.offer.candidate() !== candidate) {
                            return;
                        }
                        if (keys.length > 0 || Date.now() >= candidate.expiresAt) {
                            this.offer.clear();
                            return;
                        }
                        // Even an ignored invitation should not appear on every login.
                        this.offer.rememberChoice();
                        this.install.deferForCurrentVisit();
                        this.state.set('ready');
                    },
                    error: () => {
                        if (this.offer.candidate() === candidate) {
                            this.offer.clear();
                        }
                    },
                });
            onCleanup(() => {
                check.unsubscribe();
                this.registration?.unsubscribe();
                if (this.offer.candidate() === candidate) {
                    this.offer.clear();
                }
            });
        });
    }

    public create(): void {
        const candidate = this.offer.candidate();
        if (candidate === null || !['ready', 'cancelled', 'error'].includes(this.status())) {
            return;
        }
        if (Date.now() >= candidate.expiresAt) {
            this.offer.clear();
            return;
        }
        this.state.set('creating');
        const controller = new AbortController();
        const name = this.translate.instant('USER_MANAGE.PASSKEYS.DEFAULT_NAME');
        this.registration = this.api
            .beginRegistration()
            .pipe(
                filter(() => this.offer.candidate() === candidate && Date.now() < candidate.expiresAt),
                switchMap(async options => this.browser.registerAsync(options, controller.signal)),
                filter(() => this.offer.candidate() === candidate && Date.now() < candidate.expiresAt),
                switchMap(proof => this.api.register(proof, name)),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe({
                next: () => {
                    this.state.set('success');
                },
                error: (error: unknown) => {
                    if (this.offer.candidate() !== candidate) {
                        return;
                    }
                    const code = getStringProperty(getRecordProperty(error, 'error'), 'error');
                    if (
                        code === 'Authentication.PasskeyReauthenticationRequired' ||
                        getStringProperty(error, 'name') === 'InvalidStateError'
                    ) {
                        this.offer.clear();
                        return;
                    }
                    this.state.set(getStringProperty(error, 'name') === 'NotAllowedError' ? 'cancelled' : 'error');
                },
            });
        this.registration.add(() => {
            controller.abort();
        });
    }

    public snooze(): void {
        this.offer.rememberChoice();
        this.offer.clear();
    }

    public dismissPermanently(): void {
        this.offer.rememberChoice(true);
        this.offer.clear();
    }

    public closeSuccess(): void {
        this.offer.clear();
    }
}
