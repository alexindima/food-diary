import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { type FieldTree, form } from '@angular/forms/signals';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { ImageUploadFacade } from '../../../../../shared/lib/image-upload.facade';
import { Gender } from '../../../../../shared/models/user.data';
import type { UserFormValues } from '../../../lib/user-manage.types';
import { createUserManageFormModel } from '../../../lib/user-manage-form.mapper';
import { ProfileCoverComponent } from './profile-cover';

const heightCm = 168;
const weightKg = 64;

function setup(): { fixture: ComponentFixture<ProfileCoverComponent>; fields: FieldTree<UserFormValues>; host: HTMLElement } {
    TestBed.configureTestingModule({
        imports: [ProfileCoverComponent],
        providers: [provideTranslateTesting(), provideRouter([]), { provide: ImageUploadFacade, useValue: {} }],
    });
    const fields = TestBed.runInInjectionContext(() => form(signal(createUserManageFormModel())));
    const fixture = TestBed.createComponent(ProfileCoverComponent);
    fixture.componentRef.setInput('userForm', fields);
    fixture.componentRef.setInput('currentWeight', null);
    fixture.detectChanges();
    return { fixture, fields, host: fixture.nativeElement as HTMLElement };
}

describe('Profile cover', () => {
    it('guides the user to the first missing field, then to the first measurement or goals', () => {
        const { fixture, fields, host } = setup();
        const complete = vi.fn();
        fixture.componentInstance.complete.subscribe(complete);
        function checkStep(progress: string, target: string): void {
            fixture.detectChanges();
            expect(host.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe(progress);
            const button = host.querySelector('.cover__action button');
            if (!(button instanceof HTMLButtonElement)) {
                throw new Error('Expected next profile step');
            }
            button.click();
            expect(complete).toHaveBeenLastCalledWith(target);
        }

        checkStep('0', 'birthDate');
        fields.birthDate().value.set('1990-02-01');
        checkStep('25', 'gender');
        fields.gender().value.set(Gender.Female);
        checkStep('50', 'height');
        fields.heightCm().value.set(heightCm);
        checkStep('75', 'activity');
        expect(host.textContent).toContain('USER_MANAGE.COVER.LAST_STEP');
        fields.activityLevel().value.set('MODERATE');
        fixture.detectChanges();
        expect(host.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('100');
        expect(host.querySelector('.cover__action a')?.getAttribute('href')).toBe('/weight-history');
        fixture.componentRef.setInput('currentWeight', weightKg);
        fixture.detectChanges();
        expect(host.querySelector('.cover__action a')?.getAttribute('href')).toBe('/goals');
    });

    it('shows identity and subscription details as they load, without repeating the email', () => {
        const { fixture, fields, host } = setup();
        const billing = host.querySelector('[data-tour-id="user-manage-billing"]');
        expect(billing?.getAttribute('href')).toBe('/premium');
        expect(billing?.textContent).toContain('USER_MANAGE.BILLING_MANAGE');
        fields.email().value.set('anna@example.test');
        fixture.detectChanges();
        expect(host.querySelector('.profile-comparison__identity-copy strong')?.textContent).toBe('anna@example.test');
        expect(host.querySelector('.profile-comparison__identity-copy span')?.hasAttribute('hidden')).toBe(true);

        fields.firstName().value.set('Anna');
        fields.lastName().value.set('Lee');
        fixture.componentRef.setInput('planLabel', 'Free');
        fixture.detectChanges();
        expect(host.querySelector('.profile-comparison__identity-copy strong')?.textContent).toBe('Anna Lee');
        expect(host.querySelector('.profile-comparison__avatar')?.textContent).toContain('AL');
        expect(billing?.textContent).toContain('Free');
        expect(billing?.getAttribute('aria-label')).toContain('USER_MANAGE.BILLING_MANAGE');
    });
});
