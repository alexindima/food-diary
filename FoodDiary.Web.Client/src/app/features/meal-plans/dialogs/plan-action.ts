import { DestroyRef, inject, type Signal, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import type { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { finalize, type Observable } from 'rxjs';

import { mealPlanErrorKey } from '../lib/meal-plan-errors';

export function injectPlanAction<C, T>(
    ref: FdUiDialogRef<C, T>,
): { busy: Signal<boolean>; submit: (request: Observable<T>, errorKey: string, successKey: string) => void } {
    const busy = signal(false);
    const destroy = inject(DestroyRef);
    const toast = inject(FdUiToastService);
    const i18n = inject(TranslateService);
    function submit(request: Observable<T>, errorKey: string, successKey: string): void {
        if (busy()) {
            return;
        }
        busy.set(true);
        const release = ref.acquireDismissalLock();
        request
            .pipe(
                takeUntilDestroyed(destroy),
                finalize(() => {
                    release();
                    busy.set(false);
                }),
            )
            .subscribe({
                next: value => {
                    toast.success(i18n.instant(successKey));
                    ref.close(value);
                },
                error: (error: unknown) => toast.error(i18n.instant(mealPlanErrorKey(error, errorKey))),
            });
    }
    return { busy: busy.asReadonly(), submit };
}
