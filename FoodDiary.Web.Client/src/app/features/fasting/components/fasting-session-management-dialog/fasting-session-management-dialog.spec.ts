import { Component, input, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { FastingFacade } from '../../lib/fasting.facade';
import { FastingControlsComponent } from '../fasting-controls/fasting-controls';
import { FastingSessionManagementDialogComponent } from './fasting-session-management-dialog';

@Component({ selector: 'fd-fasting-controls', template: '' })
class FastingControlsStub {
    public readonly presentation = input.required<string>();
    public readonly showSetupStartAction = input.required<boolean>();
}

describe('FastingSessionManagementDialogComponent lifecycle', () => {
    const active = signal(true);
    const close = vi.fn();
    let fixture: ComponentFixture<FastingSessionManagementDialogComponent>;

    beforeEach(async () => {
        active.set(true);
        close.mockClear();
        await TestBed.configureTestingModule({
            imports: [FastingSessionManagementDialogComponent],
            providers: [
                provideTranslateTesting(),
                { provide: FastingFacade, useValue: { isActive: active } },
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

    it('keeps management available while the session remains active', () => {
        fixture.detectChanges();
        const controls = fixture.debugElement.query(By.directive(FastingControlsStub)).injector.get(FastingControlsStub);
        expect(controls.presentation()).toBe('dialog');
        expect(controls.showSetupStartAction()).toBe(false);
        expect(close).not.toHaveBeenCalled();
    });

    it('closes after the active session ends', () => {
        active.set(false);
        fixture.detectChanges();
        expect(close).toHaveBeenCalledTimes(1);
    });
});
