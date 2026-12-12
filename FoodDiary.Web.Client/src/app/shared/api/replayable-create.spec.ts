import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { replayableCreate } from 'fd-api/replayable-create';
import { defer, firstValueFrom, of, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

describe('replayableCreate', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it.each(['', '   '])('never repeats an unkeyed POST for a blank key %j', async key => {
        vi.useFakeTimers();
        const keys: string[] = [];
        const result = firstValueFrom(
            replayableCreate(
                actualKey =>
                    defer(() => {
                        keys.push(actualKey);
                        return keys.length === 1
                            ? throwError(() => new HttpErrorResponse({ status: HttpStatusCode.BadGateway }))
                            : of(actualKey);
                    }),
                key,
            ),
        );
        await vi.runAllTimersAsync();
        const finalKey = await result;
        expect(finalKey.trim().length).toBeGreaterThan(0);
        expect(keys).toEqual([finalKey, finalKey]);
    });

    it('allocates a key per action and reuses it for all subscriptions', async () => {
        const action = replayableCreate(key => of(key));
        const key = await firstValueFrom(action);
        expect(await firstValueFrom(action)).toBe(key);
        expect(await firstValueFrom(replayableCreate(second => of(second)))).not.toBe(key);
    });

    it.each([0, HttpStatusCode.BadGateway, HttpStatusCode.ServiceUnavailable, HttpStatusCode.GatewayTimeout])(
        'bounds retries for status %s',
        async status => {
            vi.useFakeTimers();
            const error = new HttpErrorResponse({ status });
            const send = vi.fn(() => throwError(() => error));
            const assertion = expect(firstValueFrom(replayableCreate(() => defer(send)))).rejects.toBe(error);
            await vi.runAllTimersAsync();
            await assertion;
            expect(send).toHaveBeenCalledTimes(2);
        },
    );

    it.each([HttpStatusCode.Conflict, HttpStatusCode.BadRequest, HttpStatusCode.Unauthorized, HttpStatusCode.Forbidden])(
        'keeps business errors and authorization failures terminal for status %s',
        async status => {
            const error = new HttpErrorResponse({ status, error: { error: 'Idempotency.PayloadMismatch' } });
            const send = vi.fn(() => throwError(() => error));
            await expect(firstValueFrom(replayableCreate(() => defer(send)))).rejects.toBe(error);
            expect(send).toHaveBeenCalledTimes(1);
        },
    );

    it('cancels a pending retry on unsubscribe', async () => {
        vi.useFakeTimers();
        const send = vi.fn(() => throwError(() => new HttpErrorResponse({ status: 0 })));
        const subscription = replayableCreate(() => defer(send)).subscribe();
        subscription.unsubscribe();
        await vi.runAllTimersAsync();
        expect(send).toHaveBeenCalledTimes(1);
    });
});
