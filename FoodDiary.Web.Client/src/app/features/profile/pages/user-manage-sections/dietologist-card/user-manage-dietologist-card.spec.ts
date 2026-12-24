import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { email, form, required } from '@angular/forms/signals';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import type { DietologistPermissions } from '../../../../../shared/models/dietologist.data';
import { createDietologistFormModel } from '../../../lib/user-manage-form.mapper';
import { UserManageDietologistCardComponent } from './user-manage-dietologist-card';

describe('UserManageDietologistCardComponent', () => {
    it('leaves profile access unchanged on Escape and restores keyboard focus', async () => {
        const fixture = await createComponentAsync();
        const change = vi.fn();
        fixture.componentInstance.dietologistPermissionChange.subscribe(change);
        const host = fixture.nativeElement as HTMLElement;
        const toggle = host.querySelector<HTMLButtonElement>('[data-permission="shareProfile"] button');
        toggle?.click();
        fixture.detectChanges();
        const cancel = host.querySelector<HTMLButtonElement>('[data-coach-cancel] button');
        expect(cancel).not.toBeNull();
        cancel?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        fixture.detectChanges();
        expect(host.querySelector('[data-coach-confirm]')).toBeNull();
        expect(toggle?.getAttribute('aria-checked')).toBe('true');
        expect(host.ownerDocument.activeElement).toBe(toggle);
        expect(change).not.toHaveBeenCalled();
    });

    it('clears a pending decision when the relationship is refreshed', async () => {
        const fixture = await createComponentAsync();
        const change = vi.fn();
        fixture.componentInstance.dietologistPermissionChange.subscribe(change);
        const host = fixture.nativeElement as HTMLElement;
        host.querySelector<HTMLButtonElement>('[data-permission="shareProfile"] button')?.click();
        fixture.detectChanges();
        expect(host.querySelector('[data-coach-confirm]')).not.toBeNull();
        fixture.componentRef.setInput('isLoadingDietologist', true);
        fixture.detectChanges();
        fixture.componentRef.setInput('isLoadingDietologist', false);
        fixture.detectChanges();
        expect(host.querySelector('[data-coach-confirm]')).toBeNull();
        expect(change).not.toHaveBeenCalled();
    });
});

async function createComponentAsync(): Promise<ComponentFixture<UserManageDietologistCardComponent>> {
    await TestBed.configureTestingModule({
        imports: [UserManageDietologistCardComponent],
        providers: [provideTranslateTesting()],
    }).compileComponents();

    const fixture = TestBed.createComponent(UserManageDietologistCardComponent);
    fixture.componentRef.setInput(
        'dietologistForm',
        TestBed.runInInjectionContext(() =>
            form(signal(createDietologistFormModel()), path => {
                required(path.email);
                email(path.email);
            }),
        ),
    );
    fixture.componentRef.setInput('dietologistRelationship', null);
    fixture.componentRef.setInput('dietologistPermissions', createPermissions());
    fixture.componentRef.setInput('dietologistError', null);
    fixture.componentRef.setInput('dietologistInviteEmailError', null);
    fixture.componentRef.setInput('isLoadingDietologist', false);
    fixture.componentRef.setInput('isSavingDietologistPermissions', false);
    fixture.componentRef.setInput('isSavingDietologistRelationshipAction', false);
    fixture.detectChanges();
    return fixture;
}

function createPermissions(): DietologistPermissions {
    return {
        shareProfile: true,
        shareMeals: true,
        shareStatistics: true,
        shareWeight: true,
        shareWaist: true,
        shareGoals: true,
        shareHydration: true,
        shareFasting: true,
    };
}
