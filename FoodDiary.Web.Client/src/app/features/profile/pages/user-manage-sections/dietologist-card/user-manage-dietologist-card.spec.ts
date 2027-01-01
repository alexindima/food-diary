import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { email, form, required } from '@angular/forms/signals';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import type { DietologistPermissions } from '../../../../../shared/models/dietologist.data';
import { DIETOLOGIST_INVITATION_PRESETS } from '../../../lib/user-manage-dietologist-form.mapper';
import { createDietologistFormModel } from '../../../lib/user-manage-form.mapper';
import { UserManageDietologistCardComponent } from './user-manage-dietologist-card';

it('ignores repeated actions and permission changes while a confirmation is open', async () => {
    const fixture = await createComponentAsync();
    const component = fixture.componentInstance;
    const action = vi.fn();
    component.dietologistInvite.subscribe(action);
    component.invitationPreset.subscribe(action);
    component.dietologistPermissionChange.subscribe(action);
    component['choosePreset']('nutrition');
    expect(component['confirmation']()?.kind).toBe('nutrition');
    component['executeAction']();
    component['choosePreset']('nutrition');
    component['changeDietologistPermission']({ controlName: 'shareProfile', value: false });
    expect(component['confirmation']()?.kind).toBe('nutrition');
    component['cancelConfirmation']();
    component['cancelConfirmation']();
    expect(component['confirmation']()).toBeNull();
    expect(action).not.toHaveBeenCalled();
});

describe('UserManageDietologistCardComponent', () => {
    it('confirms hiding the profile before applying the nutrition preset, and reflects manual changes', async () => {
        const fixture = await createComponentAsync();
        const host = fixture.nativeElement as HTMLElement;
        const preset = vi.fn();
        fixture.componentInstance.invitationPreset.subscribe(preset);
        const nutrition = button(host, '[data-preset="nutrition"]');
        const all = button(host, '[data-preset="all"]');
        expect(all.getAttribute('aria-pressed')).toBe('true');
        nutrition.click();
        fixture.detectChanges();
        expect(host.textContent).toContain('USER_MANAGE.DIETOLOGIST_NUTRITION_MESSAGE');
        expect(all.disabled).toBe(true);
        button(host, '[data-coach-cancel]').click();
        fixture.detectChanges();
        expect(host.ownerDocument.activeElement).toBe(nutrition);
        expect(preset).not.toHaveBeenCalled();

        nutrition.click();
        fixture.detectChanges();
        button(host, '[data-coach-confirm]').click();
        expect(preset).toHaveBeenCalledExactlyOnceWith('nutrition');
        fixture.componentRef.setInput('dietologistPermissions', DIETOLOGIST_INVITATION_PRESETS.nutrition);
        fixture.detectChanges();
        expect(nutrition.getAttribute('aria-pressed')).toBe('true');
        expect(all.getAttribute('aria-pressed')).toBe('false');
        expect(host.querySelectorAll('[role="switch"][aria-checked="true"]')).toHaveLength(2);

        fixture.componentRef.setInput('dietologistPermissions', { ...DIETOLOGIST_INVITATION_PRESETS.nutrition, shareWeight: true });
        fixture.detectChanges();
        expect(host.querySelector('[aria-pressed="true"]')).toBeNull();
        nutrition.click();
        fixture.detectChanges();
        expect(preset).toHaveBeenCalledTimes(2);
        expect(host.querySelector('[data-coach-confirm]')).toBeNull();
        all.click();
        expect(preset).toHaveBeenLastCalledWith('all');
    });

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
});

describe('Dietologist relationship loading', () => {
    it('only creates the invitation form once the first relationship result is known', async () => {
        const fixture = await createComponentAsync();
        const host = fixture.nativeElement as HTMLElement;
        fixture.componentRef.setInput('hasRelationshipResult', false);
        fixture.componentRef.setInput('isLoadingDietologist', true);
        fixture.detectChanges();
        expect(host.querySelector('[aria-busy="true"] [inert] fd-skeleton')).toBeInstanceOf(HTMLElement);
        expect(host.querySelector('input, button')).toBeNull();
        fixture.componentRef.setInput('hasRelationshipResult', true);
        fixture.componentRef.setInput('isLoadingDietologist', false);
        fixture.detectChanges();
        const input = host.querySelector('input[type="email"]');
        expect(input).toBeInstanceOf(HTMLInputElement);
        fixture.componentRef.setInput('isLoadingDietologist', true);
        fixture.detectChanges();
        expect(host.querySelector('[aria-busy="true"] input[type="email"]')).toBe(input);
        expect(button(host, '.user-manage__dietologist-summary-button').disabled).toBe(true);
        expect(button(host, '[data-preset="all"]').disabled).toBe(true);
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

function button(host: HTMLElement, selector: string): HTMLButtonElement {
    const element = host.querySelector(`${selector} button`);
    if (!(element instanceof HTMLButtonElement)) {
        throw new Error(`Expected a button in ${selector}`);
    }
    return element;
}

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
    fixture.componentRef.setInput('hasRelationshipResult', true);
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
