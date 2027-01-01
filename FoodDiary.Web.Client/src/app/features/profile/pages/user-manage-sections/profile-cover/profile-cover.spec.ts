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

function setup(): {
    fixture: ComponentFixture<ProfileCoverComponent>;
    fields: FieldTree<UserFormValues>;
    save: (patch: Partial<UserFormValues>) => void;
    host: HTMLElement;
} {
    TestBed.configureTestingModule({
        imports: [ProfileCoverComponent],
        providers: [provideTranslateTesting(), provideRouter([]), { provide: ImageUploadFacade, useValue: {} }],
    });
    const fields = TestBed.runInInjectionContext(() => form(signal(createUserManageFormModel())));
    const fixture = TestBed.createComponent(ProfileCoverComponent);
    fixture.componentRef.setInput('userForm', fields);
    fixture.componentRef.setInput('savedProfile', fields().value());
    fixture.componentRef.setInput('currentWeight', null);
    fixture.detectChanges();
    function save(patch: Partial<UserFormValues>): void {
        fixture.componentRef.setInput('savedProfile', { ...fixture.componentInstance.savedProfile(), ...patch });
    }
    return { fixture, fields, save, host: fixture.nativeElement as HTMLElement };
}

describe('Profile cover', () => {
    it('guides the user to the first missing field, then to the first measurement or goals', () => {
        const { fixture, save, host } = setup();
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
        save({ birthDate: '1990-02-01' });
        checkStep('20', 'gender');
        save({ gender: Gender.Female });
        checkStep('40', 'height');
        save({ heightCm });
        checkStep('60', 'activity');
        expect(host.textContent).toContain('USER_MANAGE.COVER.PROMPT');
        save({ activityLevel: 'MODERATE' });
        fixture.detectChanges();
        expect(host.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('80');
        expect(host.textContent).toContain('USER_MANAGE.COVER.LAST_STEP');
        expect(host.querySelector('.cover__action a')?.getAttribute('href')).toBe('/weight-history');
        fixture.componentRef.setInput('currentWeight', weightKg);
        fixture.detectChanges();
        expect(host.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('100');
        expect(host.textContent).toContain('USER_MANAGE.COVER.COMPLETE');
        expect(host.querySelector('.cover__action a')?.getAttribute('href')).toBe('/goals');
    });

    it('allows a break after @ without changing the address in either identity row', () => {
        const { fixture, fields, host } = setup();
        const address = 'alexandra.konstantinopolskaya@example.test';
        function checkAddress(selector: string): void {
            const row = host.querySelector(`.profile-comparison__identity-copy ${selector}`);
            expect(row?.textContent).toBe(address);
            const opportunity = row?.querySelector('wbr');
            expect(opportunity?.previousSibling?.textContent).toBe('alexandra.konstantinopolskaya@');
            expect(opportunity?.nextSibling?.textContent).toBe('example.test');
        }

        fields.email().value.set(address);
        fixture.detectChanges();
        checkAddress('strong');
        expect(host.querySelector('.profile-comparison__identity-copy span')?.hasAttribute('hidden')).toBe(true);

        fields.firstName().value.set('Anna');
        fields.lastName().value.set('Lee');
        fixture.detectChanges();
        checkAddress('span:not([hidden])');
        expect(host.querySelector('.profile-comparison__identity-copy strong')?.textContent).toBe('Anna Lee');
        expect(host.querySelector('.profile-comparison__avatar')?.textContent).toContain('AL');

        fields.firstName().value.set('');
        fixture.detectChanges();
        expect(host.querySelector('.profile-comparison__identity-copy strong')?.textContent).toBe('Lee');
    });

    it('keeps the subscription link as its plan label updates', () => {
        const { fixture, host } = setup();
        const billing = host.querySelector('[data-tour-id="user-manage-billing"]');
        if (!(billing instanceof HTMLAnchorElement)) {
            throw new Error('Expected the subscription link');
        }
        expect(billing.getAttribute('href')).toBe('/premium');
        expect(billing.textContent).toContain('USER_MANAGE.BILLING_MANAGE');

        fixture.componentRef.setInput('planLabel', 'Free');
        fixture.detectChanges();
        expect(billing.querySelector('span')?.textContent).toBe('USER_MANAGE.SETTINGS.PLAN · Free');
        expect(billing.title).toBe('USER_MANAGE.BILLING_MANAGE');
        expect(billing.querySelector('.cover__plan')?.textContent).toBe('Free');

        fixture.componentRef.setInput('planLabel', 'Premium');
        fixture.detectChanges();
        expect(billing.querySelector('span')?.textContent).toBe('USER_MANAGE.SETTINGS.PLAN · Premium');
    });
});

describe('Profile completion hint', () => {
    it('explains the current percentage on demand without showing personal values or advancing the form', async () => {
        const { fixture, save, host } = setup();
        const advance = vi.fn();
        fixture.componentInstance.complete.subscribe(advance);
        save({ birthDate: '1990-02-01', gender: Gender.Female, heightCm });
        fixture.componentRef.setInput('currentWeight', weightKg);
        fixture.detectChanges();

        const trigger = host.querySelector<HTMLButtonElement>('.cover__ring-trigger');
        if (trigger === null) {
            throw new Error('Expected a profile completion hint button');
        }
        expect(trigger.getAttribute('aria-label')).toContain('80%');
        trigger.click();
        await fixture.whenStable();
        const hint = host.ownerDocument.getElementById(trigger.getAttribute('aria-describedby') ?? '');
        if (hint === null) {
            throw new Error('Expected a linked hint');
        }
        expect(hint.getAttribute('role')).toBe('tooltip');
        expect(hint.textContent).toContain('USER_MANAGE.COMPARISON.COMPLETENESS_HINT');
        expect(hint.textContent).not.toContain('1990-02-01');
        const shares = hint.querySelectorAll('.completion-hint__share');
        expect(Array.from(shares, item => item.textContent)).toEqual(['20%', '20%', '20%', '+20%', '20%']);
        const missing = hint.querySelector('.completion-hint__item:not(.completion-hint__item--done)');
        expect(missing?.textContent).toContain('USER_MANAGE.ACTIVITY_LEVEL');
        expect(missing?.textContent).toContain('USER_MANAGE.COVER.MISSING');

        save({ activityLevel: 'LIGHT' });
        await fixture.whenStable();
        expect(trigger.getAttribute('aria-label')).toContain('100%');
        expect(hint.querySelectorAll('.completion-hint__item--done')).toHaveLength(shares.length);
        expect(hint.textContent).not.toContain('+20%');
        trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        expect(trigger.hasAttribute('aria-describedby')).toBe(false);
        expect(advance).not.toHaveBeenCalled();
    });
});

describe('Profile measurement availability', () => {
    it('does not suggest adding a measurement or display a partial score before its request resolves', () => {
        const { fixture, save, host } = setup();
        save({ birthDate: '1990-02-01', gender: Gender.Female, heightCm, activityLevel: 'MODERATE' });
        fixture.componentRef.setInput('currentWeight', undefined);
        fixture.detectChanges();
        expect(host.querySelectorAll('.cover__completion [aria-busy="true"] [inert] .cover__loading fd-skeleton')).toHaveLength(2);
        expect(host.querySelectorAll('.cover__completion fd-skeleton[variant="circle"]')).toHaveLength(1);
        expect(host.querySelector('.cover__ring-trigger, .cover__action a')).toBeNull();

        fixture.componentRef.setInput('hasWeightLoadError', true);
        fixture.detectChanges();
        expect(host.querySelector('.cover__loading')).toBeNull();
        expect(host.textContent).toContain('USER_MANAGE.COVER.WEIGHT_UNAVAILABLE');
        expect(host.querySelector('.cover__ring-trigger, .cover__action a')).toBeNull();

        fixture.componentRef.setInput('hasWeightLoadError', false);
        fixture.componentRef.setInput('currentWeight', weightKg);
        fixture.detectChanges();
        expect(host.querySelector('.cover__ring-trigger')?.textContent).toContain('100%');
        expect(host.querySelector('.cover__action a')?.getAttribute('href')).toBe('/goals');
    });
    it('keeps the score and the missing-weight link while refreshing a known empty measurement', () => {
        const { fixture, save, host } = setup();
        save({ birthDate: '1990-02-01', gender: Gender.Female, heightCm, activityLevel: 'MODERATE' });
        fixture.componentRef.setInput('currentWeight', null);
        fixture.detectChanges();
        const ring = host.querySelector('.cover__ring-trigger');
        const link = host.querySelector('.cover__action a');
        expect(ring).toBeInstanceOf(HTMLButtonElement);
        expect(link?.getAttribute('href')).toBe('/weight-history');
        fixture.componentRef.setInput('weightLoading', true);
        fixture.detectChanges();
        expect(host.querySelector('[aria-busy="true"] .cover__ring-trigger')).toBe(ring);
        expect(host.querySelector('.cover__action a')).toBe(link);
        expect(host.querySelector('.cover__loading')).toBeNull();
    });
});
