import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { type Observable, retry, throwError, timer } from 'rxjs';

const RETRY_DELAY_MS = 250;
const RETRYABLE_STATUSES = new Set<number>([
    0,
    HttpStatusCode.BadGateway,
    HttpStatusCode.ServiceUnavailable,
    HttpStatusCode.GatewayTimeout,
]);

function canReplay(error: unknown): boolean {
    if (!(error instanceof HttpErrorResponse)) {
        return false;
    }
    if (RETRYABLE_STATUSES.has(error.status)) {
        return true;
    }
    const body: unknown = error.error;
    return (
        error.status === Number(HttpStatusCode.Conflict) &&
        typeof body === 'object' &&
        body !== null &&
        'error' in body &&
        body.error === 'Idempotency.LeaseLost'
    );
}

// Only for endpoints with durable receipts. One action keeps its key and payload across subscriptions.
export function replayableCreate<T>(create: (idempotencyKey: string) => Observable<T>, key: string = crypto.randomUUID()): Observable<T> {
    return create(key).pipe(
        retry({
            count: 1,
            delay: (error: unknown) => (canReplay(error) ? timer(RETRY_DELAY_MS) : throwError(() => error)),
        }),
    );
}
