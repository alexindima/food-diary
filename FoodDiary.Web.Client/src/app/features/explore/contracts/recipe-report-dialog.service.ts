import { type DestroyRef, inject, Service } from '@angular/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { firstValueFrom } from 'rxjs';

import type { RecipeId } from '../../../shared/models/semantics/entity-id';

@Service()
export class RecipeReportDialogService {
    private readonly dialogs = inject(FdUiDialogService);

    public async openAsync(recipeId: RecipeId, owner: DestroyRef, isCurrent: () => boolean): Promise<void> {
        const { ReportDialogComponent } = await import('../dialogs/report-dialog/report-dialog');
        if (owner.destroyed || !isCurrent()) {
            return;
        }
        const dialog = this.dialogs.open(ReportDialogComponent, {
            preset: 'form',
            data: { target: { kind: 'recipe', recipeId } },
        });
        const unregister = owner.onDestroy(() => {
            dialog.close();
        });
        await firstValueFrom(dialog.afterClosed(), { defaultValue: undefined }).finally(unregister);
    }
}
