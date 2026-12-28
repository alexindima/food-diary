import { Component, input, signal, type TemplateRef, viewChild } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { FastingFacade } from '../../lib/fasting.facade';
import { FastingControlsComponent } from '../fasting-controls/fasting-controls';
import { FastingSessionManagementDialogComponent } from './fasting-session-management-dialog';

@Component({ selector: 'fd-fasting-controls', template: '<ng-template #endAction>End session</ng-template>' })
class FastingControlsStub {
    public readonly endActionTemplate = viewChild<TemplateRef<unknown>>('endAction');
    public readonly presentation = input.required<string>();
    public readonly showSetupStartAction = input.required<boolean>();
}

describe('FastingSessionManagementDialogComponent lifecycle', () => {
    const active = signal(true);
    const openedSession = { id: entityId<'fasting-session'>('opened-day'), plannedDurationHours: 24 };
    const currentSession = signal(openedSession);
    const close = vi.fn();
    let fixture: ComponentFixture<FastingSessionManagementDialogComponent>;

    beforeEach(async () => {
        active.set(true);
        currentSession.set(openedSession);
        close.mockClear();
        await TestBed.configureTestingModule({
            imports: [FastingSessionManagementDialogComponent],
            providers: [
                provideTranslateTesting(),
                { provide: FastingFacade, useValue: { isActive: active, currentSession } },
                { provide: FdUiDialogRef, useValue: { close } },
            ],
        })
            .overrideComponent(FastingSessionManagementDialogComponent, {
                remove: { imports: [FastingControlsComponent] },
                add: { imports: [FastingControlsStub] },
            })
            .compileComponents();
        fixture = TestBed.createComponent(FastingSessionManagementDialogComponent);
        fixture.detectChanges();
    });

    it('keeps management available when the duration changes for the same session', () => {
        currentSession.set({ ...openedSession, plannedDurationHours: 28 });
        fixture.detectChanges();
        const controls = fixture.debugElement.query(By.directive(FastingControlsStub)).injector.get(FastingControlsStub);
        expect(controls.presentation()).toBe('dialog');
        expect(controls.showSetupStartAction()).toBe(false);
        expect(close).not.toHaveBeenCalled();
    });

    it('keeps the end action in the dialog footer outside the scrollable content', () => {
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('.fd-ui-dialog__footer [fdUiDialogFooter]')?.textContent).toContain('End session');
    });

    it('closes when the cycle advances to another active session', () => {
        currentSession.set({ ...openedSession, id: entityId<'fasting-session'>('next-day') });
        fixture.detectChanges();
        expect(close).toHaveBeenCalledTimes(1);
    });

    it('closes after the active session ends', () => {
        active.set(false);
        fixture.detectChanges();
        expect(close).toHaveBeenCalledTimes(1);
    });
});
