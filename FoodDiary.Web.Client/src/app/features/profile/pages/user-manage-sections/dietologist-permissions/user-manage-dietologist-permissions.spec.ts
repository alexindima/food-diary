import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import type { DietologistPermissions } from '../../../../../shared/models/dietologist.data';
import { DIETOLOGIST_PERMISSION_OPTIONS } from '../../../lib/user-manage.config';
import { UserManageDietologistPermissionsComponent } from './user-manage-dietologist-permissions';

describe('UserManageDietologistPermissionsComponent', () => {
    it('labels each switch and counts the visible permissions as the parent changes them', async () => {
        const fixture = await createComponentAsync();
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', { USER_MANAGE: { DIETOLOGIST_PERMISSION_COUNT: '{{count}} of {{total}}' } });
        await firstValueFrom(translate.use('en'));
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const switches = host.querySelectorAll('button[role="switch"]');
        expect(switches).toHaveLength(DIETOLOGIST_PERMISSION_OPTIONS.length);
        expect(Array.from(switches, button => button.getAttribute('aria-label'))).toEqual(
            DIETOLOGIST_PERMISSION_OPTIONS.map(option => option.labelKey),
        );
        const count = host.querySelector('[aria-live="polite"]');
        expect(count?.textContent).toContain('8 of 8');
        expect(host.querySelector('[role="status"]')?.textContent.trim()).toBe('');

        fixture.componentRef.setInput('permissions', { ...createPermissions(), shareWeight: false, shareMeals: false });
        fixture.componentRef.setInput('saved', true);
        fixture.detectChanges();
        expect(count?.textContent).toContain('6 of 8');
        expect(host.querySelector('[role="status"]')?.textContent).toContain('USER_MANAGE.DIETOLOGIST_SAVED');
        expect(host.querySelectorAll('[aria-checked="false"]')).toHaveLength(2);
    });

    it('toggles the named permission once when its label is pressed', async () => {
        const fixture = await createComponentAsync();
        const permissionChange = vi.fn();
        fixture.componentInstance.permissionChange.subscribe(permissionChange);
        const host = fixture.nativeElement as HTMLElement;
        host.querySelector<HTMLElement>('[data-permission="shareMeals"] > span')?.click();
        expect(permissionChange).toHaveBeenCalledExactlyOnceWith({ controlName: 'shareMeals', value: false });
    });

    it('focuses the profile switch and leaves the confirmed value to its parent', async () => {
        const fixture = await createComponentAsync();
        const component = fixture.componentInstance;
        const permissionChange = vi.fn();
        component.permissionChange.subscribe(permissionChange);
        const button = (fixture.nativeElement as HTMLElement).querySelector('[data-permission="shareProfile"] button');
        if (!(button instanceof HTMLButtonElement)) {
            throw new Error('Expected the profile switch');
        }
        component.focusPermissionAction('profile');
        expect(document.activeElement).toBe(button);
        button.click();
        fixture.detectChanges();
        expect(permissionChange).toHaveBeenCalledExactlyOnceWith({ controlName: 'shareProfile', value: false });
        expect(button.getAttribute('aria-checked')).toBe('true');
    });

    it('keeps disabled autosave switches visually stable', async () => {
        const fixture = await createComponentAsync(true);
        const host = fixture.nativeElement as HTMLElement;
        const switchComponent = host.querySelector<HTMLElement>('fd-ui-switch');
        const switchButton = host.querySelector<HTMLButtonElement>('button[role="switch"]');

        expect(switchComponent).toBeInstanceOf(HTMLElement);
        expect(switchButton).toBeInstanceOf(HTMLButtonElement);
        expect(switchComponent?.classList.contains('user-manage__dietologist-permission-switch')).toBe(true);
        expect(switchButton?.disabled).toBe(true);
        expect(switchButton?.classList.contains('fd-ui-switch--disabled')).toBe(true);
    });
});

async function createComponentAsync(isSavingDietologist = false): Promise<ComponentFixture<UserManageDietologistPermissionsComponent>> {
    await TestBed.configureTestingModule({
        imports: [UserManageDietologistPermissionsComponent],
        providers: [provideTranslateTesting()],
    }).compileComponents();

    const fixture = TestBed.createComponent(UserManageDietologistPermissionsComponent);
    fixture.componentRef.setInput('permissions', createPermissions());
    fixture.componentRef.setInput('isSavingDietologist', isSavingDietologist);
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
