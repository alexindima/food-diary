import type { DestroyRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { Subject } from 'rxjs';
import { expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../testing/required-item';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { RecipeReportDialogService } from './recipe-report-dialog.service';

const RECIPE = entityId<'recipe'>('published-recipe');

function setupReportDialog(): {
    service: RecipeReportDialogService;
    open: ReturnType<typeof vi.fn>;
    close: ReturnType<typeof vi.fn>;
    closed: Subject<void>;
} {
    const close = vi.fn();
    const closed = new Subject<void>();
    const open = vi.fn().mockReturnValue({ close, afterClosed: () => closed });
    TestBed.configureTestingModule({ providers: [{ provide: FdUiDialogService, useValue: { open } }] });

    return { service: TestBed.inject(RecipeReportDialogService), open, close, closed };
}

it.each([
    { destroyed: true, current: true },
    { destroyed: false, current: false },
])('skips opening a recipe report for a departed page', async ({ destroyed, current }) => {
    const { service, open } = setupReportDialog();
    const onDestroy = vi.fn();
    const owner: DestroyRef = { destroyed, onDestroy };

    await service.openAsync(RECIPE, owner, () => current);

    expect(open).not.toHaveBeenCalled();
    expect(onDestroy).not.toHaveBeenCalled();
});

it('closes the recipe report when its page is destroyed and unregisters cleanup', async () => {
    const { service, open, close, closed } = setupReportDialog();
    const unregister = vi.fn();
    const onDestroy = vi.fn<(callback: () => void) => () => void>().mockReturnValue(unregister);
    const owner: DestroyRef = { destroyed: false, onDestroy };
    close.mockImplementation(() => {
        closed.complete();
    });

    const completion = service.openAsync(RECIPE, owner, () => true);
    await vi.waitFor(() => {
        expect(onDestroy).toHaveBeenCalledOnce();
    });
    expect(open).toHaveBeenCalledWith(expect.any(Function), {
        preset: 'form',
        data: { target: { kind: 'recipe', recipeId: RECIPE } },
    });

    requiredItem(onDestroy.mock.calls, 0)[0]();
    await completion;

    expect(close).toHaveBeenCalledOnce();
    expect(unregister).toHaveBeenCalledOnce();
});
