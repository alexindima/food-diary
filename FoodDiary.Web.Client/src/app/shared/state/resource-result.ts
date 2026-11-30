import type { ResourceLoaderParams } from '@angular/core';

/** A response can arrive between changing a request signal and Angular aborting its previous stream. */
export function acceptCurrentResourceResult<Request, Value>(
    { params, abortSignal }: Pick<ResourceLoaderParams<Request>, 'params' | 'abortSignal'>,
    current: () => Request | undefined,
    accept: (value: Value) => void,
): (value: Value) => void {
    return value => {
        if (!abortSignal.aborted && current() === params) {
            accept(value);
        }
    };
}
