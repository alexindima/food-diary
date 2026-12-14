import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { FdUiDateInputComponent } from 'fd-ui-kit';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { assert, beforeEach, describe, expect, it, vi } from 'vitest';

import { provideAdminTranslateTesting } from '../../../../testing/admin-translate-testing';
import { DEFAULT_ADMIN_USERS_FILTERS } from '../models/admin-users-filters';
import { AdminUsersFiltersDialogComponent } from './admin-users-filters-dialog';

const appliedFilters = { ...DEFAULT_ADMIN_USERS_FILTERS, role: 'Support', status: 'inactive' } as const;

describe('AdminUsersFiltersDialogComponent', () => {
    let fixture: ComponentFixture<AdminUsersFiltersDialogComponent>;
    let close: ReturnType<typeof vi.fn>;

    beforeEach(async () => {
        close = vi.fn();
        await TestBed.configureTestingModule({
            imports: [AdminUsersFiltersDialogComponent],
            providers: [
                provideAdminTranslateTesting(),
                { provide: FdUiDialogRef, useValue: { close } },
                { provide: FD_UI_DIALOG_DATA, useValue: appliedFilters },
            ],
        }).compileComponents();
        fixture = TestBed.createComponent(AdminUsersFiltersDialogComponent);
        fixture.detectChanges();
    });

    it('keeps edits in the dialog until applying or cancelling', () => {
        const component = fixture.componentInstance;
        component['setRole']('Admin');
        component['setStatus']('deleted');
        component['update']({ emailConfirmed: 'true' });
        expect(appliedFilters.role).toBe('Support');
        expect(close).not.toHaveBeenCalled();

        component['apply']();
        expect(close).toHaveBeenLastCalledWith({ ...appliedFilters, role: 'Admin', status: 'deleted', emailConfirmed: 'true' });

        component['cancel']();
        expect(close).toHaveBeenLastCalledWith();
    });

    it('rejects a reversed date range and applies it after one bound is cleared', () => {
        const [start, end] = fixture.debugElement.queryAll(By.directive(FdUiDateInputComponent));
        assert.isDefined(start);
        assert.isDefined(end);
        start.triggerEventHandler('valueChange', '2026-12-03');
        end.triggerEventHandler('valueChange', '2026-12-01');
        fixture.detectChanges();

        const root = fixture.nativeElement as HTMLElement;
        expect(root.querySelector('[role="alert"]')).not.toBeNull();
        fixture.componentInstance['apply']();
        expect(close).not.toHaveBeenCalled();

        start.triggerEventHandler('valueChange', null);
        fixture.detectChanges();
        expect(root.querySelector('[role="alert"]')).toBeNull();
        fixture.componentInstance['apply']();
        expect(close).toHaveBeenCalledWith({ ...appliedFilters, lastActiveFrom: '', lastActiveTo: '2026-12-01' });
    });

    it('resets to the standard filters without applying automatically', () => {
        const component = fixture.componentInstance;
        component['setStatus'](null);
        expect(component['draft']().status).toBe('active');
        component['reset']();
        expect(close).not.toHaveBeenCalled();
        component['apply']();
        expect(close).toHaveBeenCalledWith(DEFAULT_ADMIN_USERS_FILTERS);
    });
});
