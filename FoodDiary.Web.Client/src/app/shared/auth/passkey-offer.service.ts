import { DestroyRef, inject, Service, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { type Subscription, timer } from 'rxjs';

import type { UserId } from '../models/semantics/entity-id';
import { BrowserStorageService } from '../platform/browser-storage.service';

// Registration requires a newly authenticated browser session on the server.
const REGISTRATION_WINDOW_MS = 600_000;
const OFFER_COOLDOWN_MS = 2_592_000_000;

type Candidate = { readonly key: string; readonly expiresAt: number };

@Service()
export class PasskeyOfferService {
    private readonly storage = inject(BrowserStorageService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly current = signal<Candidate | null>(null);
    private expiration?: Subscription;

    public readonly candidate = this.current.asReadonly();

    public recordSignIn(userId: UserId, signIn: number | 'registration'): void {
        this.clear();
        const key = `fd-passkey-promotion-v1:${userId}`;
        const previous = this.storage.getItem('local', key);
        if (previous === null) {
            this.storage.setItem('local', key, 'seen');
            return;
        }
        if (signIn === 'registration' || previous === 'never') {
            return;
        }
        const expiresAt = signIn + REGISTRATION_WINDOW_MS;
        const now = Date.now();
        if (expiresAt <= now || (previous !== 'seen' && Number(previous) > now)) {
            return;
        }
        // The opportunity belongs to this login only. Reloads never restore it.
        this.current.set({ key, expiresAt });
        this.expiration = timer(expiresAt - now)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => {
                this.clear();
            });
    }

    public rememberChoice(never = false): void {
        const candidate = this.current();
        if (candidate !== null && this.storage.getItem('local', candidate.key) !== 'never') {
            this.storage.setItem('local', candidate.key, never ? 'never' : String(Date.now() + OFFER_COOLDOWN_MS));
        }
    }

    public clear(): void {
        this.expiration?.unsubscribe();
        this.current.set(null);
    }
}
