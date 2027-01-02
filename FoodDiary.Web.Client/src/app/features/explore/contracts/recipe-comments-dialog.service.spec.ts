import { DestroyRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { Subject } from 'rxjs';
import { expect, it, vi } from 'vitest';

import { entityId } from '../../../shared/models/semantics/entity-id';
import { RecipeCommentsDialogService } from './recipe-comments-dialog.service';

it('ignores obsolete comment links and closes an open dialog with its owner', async () => {
    const closed = new Subject<void>();
    const close = vi.fn(() => {
        closed.complete();
    });
    const open = vi.fn(() => ({ afterClosed: (): Subject<void> => closed, close }));
    TestBed.configureTestingModule({ providers: [{ provide: FdUiDialogService, useValue: { open } }] });
    const service = TestBed.inject(RecipeCommentsDialogService);
    const owner = TestBed.inject(DestroyRef);
    const recipeId = entityId<'recipe'>('recipe');
    await service.openAsync(recipeId, owner, () => false);
    expect(open).not.toHaveBeenCalled();
    const current = service.openAsync(recipeId, owner, () => true);
    await vi.dynamicImportSettled();
    expect(open).toHaveBeenCalledOnce();
    TestBed.resetTestingModule();
    await current;
    expect(close).toHaveBeenCalledOnce();
});
