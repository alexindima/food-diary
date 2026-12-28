import { signal, type WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { UserService } from '../../../shared/api/user.service';
import type { DashboardLayoutSettings } from '../../../shared/models/user.data';
import { DashboardSetupFacade } from './dashboard-setup.facade';

describe('DashboardSetupFacade', () => {
    it('saves dismissal in account preferences while retaining desktop and mobile layouts', async () => {
        const { facade, userService, error } = setup();
        await facade.dismissAsync();
        expect(userService.updateDashboardLayout).toHaveBeenCalledWith({
            web: ['summary', 'hydration'],
            mobile: ['summary', 'meals'],
            setupHintDismissed: true,
        });
        expect(error).not.toHaveBeenCalled();
        expect(facade.isSaving()).toBe(false);
    });

    it.each([of(null), throwError(() => new Error('offline'))])('allows retry when dismissal could not be saved', async failure => {
        const { facade, userService, error } = setup();
        userService.updateDashboardLayout.mockReturnValueOnce(failure);
        await facade.dismissAsync();
        expect(error).toHaveBeenCalledExactlyOnceWith('DASHBOARD.INITIAL_SETUP.SAVE_ERROR');
        error.mockClear();
        expect(facade.isSaving()).toBe(false);
        await facade.dismissAsync();
        expect(error).not.toHaveBeenCalled();
        expect(userService.updateDashboardLayout).toHaveBeenCalledTimes(2);
    });

    it('ignores repeated close clicks until the pending save completes', async () => {
        const { facade, userService, error } = setup();
        const pending = new Subject<{ dashboardLayout: { setupHintDismissed: boolean } }>();
        userService.updateDashboardLayout.mockReturnValueOnce(pending);
        const saving = facade.dismissAsync();
        await facade.dismissAsync();
        expect(facade.isSaving()).toBe(true);
        expect(userService.updateDashboardLayout).toHaveBeenCalledOnce();
        pending.next({ dashboardLayout: { setupHintDismissed: true } });
        pending.complete();
        await saving;
        expect(facade.isSaving()).toBe(false);
        expect(error).not.toHaveBeenCalled();
    });
});

function setup(): {
    error: ReturnType<typeof vi.fn>;
    facade: DashboardSetupFacade;
    userService: { user: WritableSignal<{ dashboardLayout: DashboardLayoutSettings }>; updateDashboardLayout: ReturnType<typeof vi.fn> };
} {
    TestBed.resetTestingModule();
    const userService = {
        user: signal<{ dashboardLayout: DashboardLayoutSettings }>({
            dashboardLayout: { web: ['summary', 'hydration'], mobile: ['summary', 'meals'] },
        }),
        updateDashboardLayout: vi.fn().mockReturnValue(of({ dashboardLayout: { setupHintDismissed: true } })),
    };
    const error = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            DashboardSetupFacade,
            { provide: UserService, useValue: userService },
            { provide: FdUiToastService, useValue: { error } },
            { provide: FdUiDialogService, useValue: { open: vi.fn() } },
            { provide: TranslateService, useValue: { instant: (key: string): string => key } },
        ],
    });
    return { facade: TestBed.inject(DashboardSetupFacade), userService, error };
}
