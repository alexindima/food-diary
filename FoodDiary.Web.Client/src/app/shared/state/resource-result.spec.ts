import { signal } from '@angular/core';
import { Subject, tap } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { acceptCurrentResourceResult } from './resource-result';

describe('acceptCurrentResourceResult', () => {
    it('forwards the stream while publishing only responses that still belong to the current request', () => {
        const first = { filter: 'first' };
        const replacement = { filter: 'replacement' };
        const current = signal<typeof first | undefined>(first);
        const abort = new AbortController();
        const responses = new Subject<string>();
        const publish = vi.fn<(value: string) => void>();
        const downstream = vi.fn<(value: string) => void>();
        const subscription = responses
            .pipe(tap(acceptCurrentResourceResult({ params: first, abortSignal: abort.signal }, current, publish)))
            .subscribe(downstream);

        responses.next('current result');
        current.set(replacement);
        responses.next('superseded before abort');
        current.set(first);
        abort.abort();
        responses.next('aborted even though still selected');
        responses.complete();

        expect(publish.mock.calls).toEqual([['current result']]);
        expect(downstream.mock.calls).toEqual([['current result'], ['superseded before abort'], ['aborted even though still selected']]);
        expect(subscription.closed).toBe(true);
    });
});
