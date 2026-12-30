import { createEnvironmentInjector, DestroyRef, EnvironmentInjector, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type FdUiDialogConfig, FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { type PublicAuthDialogRef, PublicAuthDialogService } from './public-auth-dialog.service';

describe('Public account-access dialog', () => {
    it('does not render an interactive overlay during server rendering', async () => {
        const open = vi.fn();
        TestBed.configureTestingModule({
            providers: [
                provideTranslateTesting(),
                { provide: PLATFORM_ID, useValue: 'server' },
                { provide: FdUiDialogService, useValue: { open } },
            ],
        });
        const result = await TestBed.inject(PublicAuthDialogService).openAsync({ mode: 'login' });
        expect(result).toBeNull();
        expect(open).not.toHaveBeenCalled();
    });

    it('does not open the dialog after its route owner is destroyed during loading', async () => {
        const open = vi.fn();
        TestBed.configureTestingModule({
            providers: [provideTranslateTesting(), { provide: FdUiDialogService, useValue: { open } }],
        });
        const owner = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
        const pendingDialog = TestBed.inject(PublicAuthDialogService).openAsync({
            mode: 'login',
            returnUrl: '/explore',
            destroyRef: owner.get(DestroyRef),
        });

        owner.destroy();

        await expect(pendingDialog).resolves.toBeNull();
        expect(open).not.toHaveBeenCalled();
    });

    it.each(['login', 'register'] as const)('focuses the named %s dialog and preserves the return destination', async mode => {
        const open = vi.fn<(component: unknown, config: FdUiDialogConfig) => PublicAuthDialogRef>().mockReturnValue({
            afterClosed: () => of(undefined),
        });
        TestBed.configureTestingModule({
            providers: [provideTranslateTesting(), { provide: FdUiDialogService, useValue: { open } }],
        });
        await TestBed.inject(PublicAuthDialogService).openAsync({ mode, returnUrl: '/explore' });
        expect(open).toHaveBeenCalledWith(
            expect.any(Function),
            expect.objectContaining({
                ariaLabel: 'AUTH.DIALOG_TITLE',
                autoFocus: 'dialog',
            }),
        );
        expect(requiredItem(open.mock.calls, 0)[1].data).toMatchObject({ mode, returnUrl: '/explore' });
    });
});

it.each([true, false])('closes only a still open dialog on owner destruction (already closed: %s)', async alreadyClosed => {
    const close = vi.fn();
    const closed = new Subject<void>();
    const open = vi.fn().mockReturnValue({ close, afterClosed: () => closed });
    TestBed.configureTestingModule({ providers: [provideTranslateTesting(), { provide: FdUiDialogService, useValue: { open } }] });
    const owner = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    await TestBed.inject(PublicAuthDialogService).openAsync({ mode: 'login', destroyRef: owner.get(DestroyRef) });
    expect(open).toHaveBeenCalledOnce();
    if (alreadyClosed) {
        closed.complete();
    }
    owner.destroy();
    expect(close).toHaveBeenCalledTimes(alreadyClosed ? 0 : 1);
});
