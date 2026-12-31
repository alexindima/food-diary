import { inject, Service } from '@angular/core';

import { BrowserStorageService } from '../../../shared/platform/browser-storage.service';

const LAST_METHOD = 'fd.auth.lastMethod';
export type QuickSignIn = 'google' | 'facebook' | 'telegram' | 'passkey';

/** A device-local display preference. Never store an address, account ID or credential. */
@Service()
export class SignInPreferenceService {
    private readonly storage = inject(BrowserStorageService);

    public read(): QuickSignIn | null {
        const method = this.storage.getItem('local', LAST_METHOD);
        return method === 'google' || method === 'facebook' || method === 'telegram' || method === 'passkey' ? method : null;
    }

    public remember(method: QuickSignIn | 'email'): void {
        if (method === 'email') {
            this.storage.removeItem('local', LAST_METHOD);
        } else {
            this.storage.setItem('local', LAST_METHOD, method);
        }
    }
}
