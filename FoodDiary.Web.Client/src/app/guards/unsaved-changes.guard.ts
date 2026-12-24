import { inject } from '@angular/core';
import type { CanDeactivateFn } from '@angular/router';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { from, type Observable, of, switchMap } from 'rxjs';

import {
    UnsavedChangesDialogComponent,
    type UnsavedChangesDialogResult,
} from '../components/shared/unsaved-changes-dialog/unsaved-changes-dialog';
import { type UnsavedChangesHandler, UnsavedChangesService } from '../services/unsaved-changes.service';
import { SessionEventsService } from '../shared/auth/session-events.service';

const isPromiseLike = (value: unknown): value is PromiseLike<unknown> =>
    typeof value === 'object' && value !== null && 'then' in value && typeof value.then === 'function';

const toObservable = (value: ReturnType<UnsavedChangesHandler['save']>): Observable<boolean | void> => {
    if (isPromiseLike(value)) {
        return from(value);
    }
    return of(value);
};

export const unsavedChangesGuard: CanDeactivateFn<unknown> = () => {
    if (inject(SessionEventsService).isSessionEndNavigation) {
        return true;
    }
    const unsavedChangesService = inject(UnsavedChangesService);
    const dialogService = inject(FdUiDialogService);
    const handler = unsavedChangesService.getHandler();

    if (handler === null) {
        return true;
    }

    // Clicking a navigation link can commit the focused input before the guard runs.
    const pending = handler.pendingAutosave?.();
    if (pending !== undefined && pending !== null) {
        return from(pending).pipe(
            switchMap(() =>
                handler === unsavedChangesService.getHandler() && handler.hasChanges() ? confirmChanges(handler, dialogService) : of(true),
            ),
        );
    }
    return handler.hasChanges() ? confirmChanges(handler, dialogService) : true;
};

function confirmChanges(handler: UnsavedChangesHandler, dialogService: FdUiDialogService): Observable<boolean> {
    return dialogService
        .open<UnsavedChangesDialogComponent, null, UnsavedChangesDialogResult>(UnsavedChangesDialogComponent, {
            preset: 'confirm',
        })
        .afterClosed()
        .pipe(
            switchMap(result => {
                if (result === 'save') {
                    return toObservable(handler.save()).pipe(switchMap(saveResult => of(saveResult !== false)));
                }
                if (result === 'discard') {
                    handler.discard();
                    return of(true);
                }
                return of(false);
            }),
        );
}
