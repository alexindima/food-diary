import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { EMAIL_CODE_LIFETIME_MS, PendingEmailCodeService } from './pending-email-code.service';

describe('PendingEmailCodeService', () => {
    afterEach(() => {
        sessionStorage.removeItem('fd.auth.pendingEmail');
        vi.useRealTimers();
    });

    it('keeps the original deadline and never restores a linking challenge into regular login', () => {
        vi.useFakeTimers();
        const pending = TestBed.inject(PendingEmailCodeService);
        const entry = { address: 'reader@example.test', sentAt: Date.now(), existingAccountOnly: true, linking: true };
        pending.save(entry);
        expect(pending.read(false)).toBeNull();
        vi.advanceTimersByTime(EMAIL_CODE_LIFETIME_MS - 1);
        expect(pending.read(true)).toEqual(entry);
        vi.advanceTimersByTime(1);
        expect(pending.read(true)).toBeNull();
        expect(sessionStorage.getItem('fd.auth.pendingEmail')).toBeNull();
    });

    it('discards invalid metadata, including future send times', () => {
        const pending = TestBed.inject(PendingEmailCodeService);
        for (const value of [
            {},
            { address: 'reader@example.test', sentAt: Date.now() + EMAIL_CODE_LIFETIME_MS, existingAccountOnly: false, linking: false },
        ]) {
            sessionStorage.setItem('fd.auth.pendingEmail', JSON.stringify(value));
            expect(pending.read(false)).toBeNull();
            expect(sessionStorage.getItem('fd.auth.pendingEmail')).toBeNull();
        }
    });
});
