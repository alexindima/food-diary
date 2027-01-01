import { Directive } from '@angular/core';

export type FdUiCardLoading = 'idle' | 'initial' | 'refreshing';

/** A settled empty result counts as current. Data for another key does not. */
export function fdUiCardLoading(pending: boolean, hasCurrentData: boolean): FdUiCardLoading {
    if (!pending) {
        return 'idle';
    }
    return hasCurrentData ? 'refreshing' : 'initial';
}

@Directive({ selector: 'ng-template[fdUiCardSkeleton]' })
export class FdUiCardSkeletonDirective {}

@Directive({ selector: 'ng-template[fdUiCardContent]' })
export class FdUiCardContentDirective {}
