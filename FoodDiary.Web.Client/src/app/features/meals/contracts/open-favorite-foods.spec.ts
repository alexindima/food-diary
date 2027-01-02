import type { DestroyRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { firstValueFrom, of } from 'rxjs';
import { expect, it, vi } from 'vitest';

import { openFavoriteFoods } from './open-favorite-foods';

it.each([false, true])('opens a lazy favorites list only for a live owner (destroyed: %s)', async destroyed => {
    const open = vi.fn(() => ({ afterClosed: vi.fn(() => of(true)), close: vi.fn() }));
    TestBed.configureTestingModule({ providers: [{ provide: FdUiDialogService, useValue: { open } }] });
    const owner: DestroyRef = { destroyed: false, onDestroy: vi.fn(() => vi.fn()) };
    const data = { tab: 'overview' as const };
    const result = firstValueFrom(openFavoriteFoods(TestBed.inject(FdUiDialogService), owner, data), { defaultValue: null });
    if (destroyed) {
        Object.assign(owner, { destroyed: true });
        await expect(result).resolves.toBeNull();
        expect(open).not.toHaveBeenCalled();
    } else {
        await expect(result).resolves.toBe(true);
        expect(open).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { preset: 'list', size: 'md', data });
    }
});
