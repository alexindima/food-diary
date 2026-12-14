import type { DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { finalize, type Observable } from 'rxjs';

export function afterOwnedDialogClosed<Result>(
    dialog: Pick<FdUiDialogRef<unknown, Result>, 'afterClosed' | 'close'>,
    owner: DestroyRef,
): Observable<Result | undefined> {
    return dialog.afterClosed().pipe(
        takeUntilDestroyed(owner),
        finalize(() => {
            if (owner.destroyed) {
                dialog.close();
            }
        }),
    );
}
