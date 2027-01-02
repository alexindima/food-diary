import type { DestroyRef } from '@angular/core';
import type { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { defer, EMPTY, type Observable, switchMap } from 'rxjs';

import { afterOwnedDialogClosed } from '../../../shared/ui/after-owned-dialog-closed';
import type { FavoriteFoodsData } from './favorite-foods';

export function openFavoriteFoods(dialog: FdUiDialogService, owner: DestroyRef, data: FavoriteFoodsData): Observable<boolean | undefined> {
    return defer(async () => import('../dialogs/favorite-foods-dialog/favorite-foods-dialog')).pipe(
        switchMap(({ FavoriteFoodsDialogComponent }) => {
            if (owner.destroyed) {
                return EMPTY;
            }
            const ref = dialog.open<InstanceType<typeof FavoriteFoodsDialogComponent>, FavoriteFoodsData, boolean>(
                FavoriteFoodsDialogComponent,
                { preset: 'list', size: 'md', data },
            );
            return afterOwnedDialogClosed(ref, owner);
        }),
    );
}
