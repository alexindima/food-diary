import { inject, Service } from '@angular/core';

import { MS_PER_MINUTE } from '../../../shared/lib/time.constants';
import { getNumberProperty, getRecordProperty, getStringProperty } from '../../../shared/lib/unknown-value.utils';
import { BrowserStorageService } from '../../../shared/platform/browser-storage.service';

// The server owns validity. This short-lived tab state is only for returning from the mail app.
const LIFETIME_MINUTES = 10;
const MAX_ADDRESS_LENGTH = 320;
export const EMAIL_CODE_LIFETIME_MS = LIFETIME_MINUTES * MS_PER_MINUTE;
const KEY = 'fd.auth.pendingEmail';

export type PendingEmailCode = {
    address: string;
    sentAt: number;
    existingAccountOnly: boolean;
    linking: boolean;
};

function validAddress(entry: unknown): string | null {
    const address = getStringProperty(entry, 'address');
    return address !== undefined && address.length <= MAX_ADDRESS_LENGTH && /^[^\s@]+@[^\s@]+$/u.test(address) ? address : null;
}

function activeRequestTime(entry: unknown): number | null {
    const sentAt = getNumberProperty(entry, 'sentAt');
    const now = Date.now();
    return sentAt !== undefined && Number.isSafeInteger(sentAt) && sentAt <= now && sentAt + EMAIL_CODE_LIFETIME_MS > now ? sentAt : null;
}

@Service()
export class PendingEmailCodeService {
    private readonly storage = inject(BrowserStorageService);

    public save(pending: PendingEmailCode): void {
        this.storage.setJson('session', KEY, pending);
    }

    public read(linking: boolean): PendingEmailCode | null {
        const entry = this.storage.getJson('session', KEY);
        if (entry === null) {
            return null;
        }
        const address = validAddress(entry);
        const sentAt = activeRequestTime(entry);
        const existingAccountOnly = getRecordProperty(entry, 'existingAccountOnly');
        const forLink = getRecordProperty(entry, 'linking');
        if (address === null || sentAt === null || typeof existingAccountOnly !== 'boolean' || typeof forLink !== 'boolean') {
            this.clear();
            return null;
        }
        return forLink === linking ? { address, sentAt, existingAccountOnly, linking } : null;
    }

    public clear(): void {
        this.storage.removeItem('session', KEY);
    }
}
