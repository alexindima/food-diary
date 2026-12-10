import { describe, expect, it } from 'vitest';

import { realtimeReconnectPolicy } from './reconnect-policy';

const RETRY_ATTEMPTS = 40;
const MAX_RETRY_DELAY_MS = 30_000;
const MAINTENANCE_WINDOW_MS = 420_000;

describe('real-time reconnect policy', () => {
    it('keeps retrying beyond a long maintenance window with a bounded delay', () => {
        let elapsedMilliseconds = 0;
        for (let previousRetryCount = 0; previousRetryCount < RETRY_ATTEMPTS; previousRetryCount++) {
            const delay = realtimeReconnectPolicy.nextRetryDelayInMilliseconds({
                previousRetryCount,
                elapsedMilliseconds,
                retryReason: new Error('Service temporarily unavailable'),
            });
            expect(delay).not.toBeNull();
            expect(delay).toBeGreaterThanOrEqual(0);
            expect(delay).toBeLessThanOrEqual(MAX_RETRY_DELAY_MS);
            elapsedMilliseconds += delay ?? 0;
        }
        expect(elapsedMilliseconds).toBeGreaterThan(MAINTENANCE_WINDOW_MS);
    });
});
