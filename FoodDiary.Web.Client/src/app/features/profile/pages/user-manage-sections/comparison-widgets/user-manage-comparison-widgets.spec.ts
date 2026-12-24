import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { type FieldTree, form, validate } from '@angular/forms/signals';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { ImageUploadFacade } from '../../../../../shared/lib/image-upload.facade';
import { MeasurementSystemService } from '../../../../../shared/measurements/measurement-system.service';
import { Gender } from '../../../../../shared/models/user.data';
import type { UserFormValues } from '../../../lib/user-manage.types';
import { createUserManageFormModel } from '../../../lib/user-manage-form.mapper';
import { UserManageComparisonWidgetsComponent } from './user-manage-comparison-widgets';

let fixture: ComponentFixture<UserManageComparisonWidgetsComponent>;
let userForm: FieldTree<UserFormValues>;
let input: HTMLInputElement;
let patched: Mock<(patch: Partial<UserFormValues>) => void>;
let originalMeasurementSystem: string | null;
const originalScrollIntoView = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');
const originalHeightCm = 170;
const fullHeightCm = 170.2;
const feetOnlyHeightCm = 152.4;
const inchesOnlyHeightCm = 17.8;
const tallerHeightCm = 180;

beforeEach(() => {
    originalMeasurementSystem = localStorage.getItem('fd_measurement_system');
    Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
    vi.spyOn(Intl, 'supportedValuesOf').mockReturnValue(['America/New_York', 'Asia/Tbilisi', 'Europe/Paris']);
    TestBed.configureTestingModule({
        imports: [UserManageComparisonWidgetsComponent],
        providers: [provideTranslateTesting(), provideRouter([]), { provide: ImageUploadFacade, useValue: {} }],
    });
    const invalidBirthDate = signal(false);
    userForm = TestBed.runInInjectionContext(() =>
        form(signal({ ...createUserManageFormModel(), timeZoneId: 'Asia/Tbilisi' }), path => {
            validate(path.birthDate, () => (invalidBirthDate() ? { kind: 'birthDateInput' } : undefined));
        }),
    );
    fixture = TestBed.createComponent(UserManageComparisonWidgetsComponent);
    fixture.componentInstance.birthDateInputInvalidChange.subscribe(invalid => {
        invalidBirthDate.set(invalid);
    });
    fixture.componentRef.setInput('userForm', userForm);
    for (const name of ['genderOptions', 'languageOptions', 'themeOptions', 'uiStyleOptions', 'activityLevelOptions']) {
        fixture.componentRef.setInput(name, []);
    }
    fixture.componentRef.setInput('currentWeight', null);
    fixture.componentRef.setInput('currentWaist', null);
    patched = vi.fn();
    fixture.componentInstance.userFormPatch.subscribe(patch => {
        patched(patch);
        if ('timeZoneId' in patch && patch.timeZoneId !== undefined) {
            userForm.timeZoneId().value.set(patch.timeZoneId);
        }
        if ('desiredWeightKg' in patch && patch.desiredWeightKg !== undefined) {
            userForm.desiredWeightKg().value.set(patch.desiredWeightKg);
        }
        if ('heightCm' in patch && patch.heightCm !== undefined) {
            userForm.heightCm().value.set(patch.heightCm);
        }
    });
    fixture.detectChanges();
    const control = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('fd-ui-autocomplete input');
    if (control === null) {
        throw new Error('Time zone search input was not rendered');
    }
    input = control;
});

afterEach(() => {
    if (originalMeasurementSystem === null) {
        localStorage.removeItem('fd_measurement_system');
    } else {
        localStorage.setItem('fd_measurement_system', originalMeasurementSystem);
    }
    vi.restoreAllMocks();
    if (originalScrollIntoView === undefined) {
        Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    } else {
        Object.defineProperty(Element.prototype, 'scrollIntoView', originalScrollIntoView);
    }
});

describe('Profile navigation', () => {
    it('keeps subscription and privacy together in the cover and outside the settings accordions', () => {
        const host = fixture.nativeElement as HTMLElement;
        const billing = host.querySelector('fd-profile-cover [data-tour-id="user-manage-billing"]');
        const privacy = host.querySelector('fd-profile-cover [data-tour-id="user-manage-privacy"]');
        if (!(billing instanceof HTMLAnchorElement) || !(privacy instanceof HTMLAnchorElement)) {
            throw new Error('Expected both navigation links in the profile cover');
        }

        expect(billing.getAttribute('href')).toBe('/premium');
        expect(privacy.getAttribute('href')).toBe('/privacy-settings');
        expect(billing.nextElementSibling).toBe(privacy);
        expect(host.querySelectorAll('a[href="/premium"]')).toHaveLength(1);
        expect(host.querySelectorAll('a[href="/privacy-settings"]')).toHaveLength(1);
        expect(host.querySelector('.settings a[href="/privacy-settings"]')).toBeNull();
        expect(host.querySelector('[profileBilling]')).toBeNull();
    });
});

describe('Profile settings accordions', () => {
    function toggle(section: string): void {
        const host = fixture.nativeElement as HTMLElement;
        const summary = host.querySelector(`details[data-profile-settings="${section}"] > summary`);
        if (!(summary instanceof HTMLElement)) {
            throw new Error(`Missing summary for ${section}`);
        }
        summary.click();
        fixture.detectChanges();
    }

    function openSections(): string[] {
        const host = fixture.nativeElement as HTMLElement;
        return Array.from(
            host.querySelectorAll('details[data-profile-settings][open]'),
            section => section.getAttribute('data-profile-settings') ?? '',
        );
    }

    it('allows one open section per group and collapses the active section on a second click', () => {
        expect(openSections()).toEqual([]);
        toggle('personal');
        toggle('appearance');
        expect(openSections()).toEqual(['personal', 'appearance']);
        toggle('security');
        expect(openSections()).toEqual(['security', 'appearance']);
        toggle('locale');
        expect(openSections()).toEqual(['security', 'locale']);
        toggle('coach');
        toggle('notifications');
        expect(openSections()).toEqual(['coach', 'notifications']);
        toggle('coach');
        expect(openSections()).toEqual(['notifications']);
        toggle('notifications');
        expect(openSections()).toEqual([]);
    });

    it('keeps unsaved personal details when returning from a requested security section', () => {
        toggle('personal');
        const host = fixture.nativeElement as HTMLElement;
        const selector = '[data-user-field="firstName"] input';
        const firstName = host.querySelector(selector);
        if (!(firstName instanceof HTMLInputElement)) {
            throw new Error('Expected the first name field');
        }
        firstName.value = 'Mira';
        firstName.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();

        fixture.componentRef.setInput('securityRequested', true);
        fixture.detectChanges();
        expect(openSections()).toEqual(['security']);
        toggle('personal');

        expect(openSections()).toEqual(['personal']);
        expect(host.querySelector<HTMLInputElement>(selector)?.value).toBe('Mira');
        expect(userForm.firstName().value()).toBe('Mira');
        expect(userForm.firstName().dirty()).toBe(true);
    });
});

function personalInput(selector: string): HTMLInputElement {
    const field = (fixture.nativeElement as HTMLElement).querySelector(`[data-profile-settings="personal"] ${selector} input`);
    if (!(field instanceof HTMLInputElement)) {
        throw new Error(`Expected the profile input for ${selector}`);
    }
    return field;
}

function type(field: HTMLInputElement, text: string): void {
    field.value = text;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
}

function enter(field: HTMLElement, isComposing = false): boolean {
    return field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, isComposing }));
}

describe('Personal text input commits', () => {
    it('commits names on an intentional Enter or focusout, including native autofill', () => {
        const commit = vi.fn();
        fixture.componentInstance.fieldCommit.subscribe(commit);
        const firstName = personalInput('[data-user-field="firstName"]');
        type(firstName, 'Mi');
        expect(enter(firstName, true)).toBe(true);
        expect(commit).not.toHaveBeenCalled();
        type(firstName, 'Mira');
        expect(enter(firstName)).toBe(false);
        expect(commit).toHaveBeenCalledExactlyOnceWith('firstName');
        const lastName = personalInput('[data-user-field="lastName"]');
        lastName.value = 'Stone';
        lastName.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
        expect(patched).toHaveBeenLastCalledWith({ lastName: 'Stone' });
        expect(commit).toHaveBeenLastCalledWith('lastName');
    });

    it('keeps incomplete manual dates local and commits valid dates and explicit clears', () => {
        const commit = vi.fn();
        fixture.componentInstance.fieldCommit.subscribe(key => {
            commit(key, userForm.birthDate().value());
        });
        const date = personalInput('fd-ui-date-input');
        type(date, '02/28/2000');
        type(date, '02/29/2');
        expect(enter(date)).toBe(false);
        date.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
        expect(commit).not.toHaveBeenCalled();
        type(date, '02/29/2000');
        expect(commit).not.toHaveBeenCalled();
        expect(enter(date)).toBe(false);
        expect(commit).toHaveBeenCalledExactlyOnceWith('birthDate', '2000-02-29');
        type(date, '');
        expect(commit).toHaveBeenCalledOnce();
        date.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
        expect(commit).toHaveBeenLastCalledWith('birthDate', null);
    });
});

describe('Personal picker commits', () => {
    it('leaves Enter available on the calendar button and commits the chosen day immediately', async () => {
        const commit = vi.fn();
        userForm.birthDate().value.set('2000-02-28');
        fixture.detectChanges();
        fixture.componentInstance.fieldCommit.subscribe(key => {
            commit(key, userForm.birthDate().value());
        });
        const button = personalInput('fd-ui-date-input').closest('fd-ui-date-input')?.querySelector('button[aria-haspopup="dialog"]');
        if (!(button instanceof HTMLButtonElement)) {
            throw new Error('Expected a calendar button');
        }
        expect(enter(button)).toBe(true);
        button.click();
        fixture.detectChanges();
        await fixture.whenStable();
        const day = document.querySelector('fd-ui-calendar [data-date="2000-02-29"]');
        if (!(day instanceof HTMLButtonElement)) {
            throw new Error('Expected leap day in the calendar');
        }
        expect(commit).not.toHaveBeenCalled();
        day.click();
        expect(commit).toHaveBeenCalledExactlyOnceWith('birthDate', '2000-02-29');
    });

    it('commits the selected gender without waiting for a blur', async () => {
        const commit = vi.fn();
        fixture.componentInstance.fieldCommit.subscribe(key => {
            commit(key, userForm.gender().value());
        });
        fixture.componentRef.setInput('genderOptions', [{ label: 'Female', value: Gender.Female }]);
        fixture.detectChanges();
        const button = (fixture.nativeElement as HTMLElement).querySelector('[data-profile-gender] button');
        if (!(button instanceof HTMLButtonElement)) {
            throw new Error('Expected a gender select trigger');
        }
        button.click();
        fixture.detectChanges();
        await fixture.whenStable();
        const option = document.querySelector('[role="option"]');
        if (!(option instanceof HTMLButtonElement)) {
            throw new Error('Expected a gender option');
        }
        option.click();
        expect(patched).toHaveBeenCalledExactlyOnceWith({ gender: Gender.Female });
        expect(commit).toHaveBeenCalledExactlyOnceWith('gender', Gender.Female);
    });
});

describe('Profile time zone saved selection', () => {
    it('preserves the saved zone without dirtying the profile when Enter follows focus alone', async () => {
        input.focus();
        fixture.detectChanges();
        await fixture.whenStable();

        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        fixture.detectChanges();

        expect(input.value).toBe('Asia/Tbilisi');
        expect(userForm.timeZoneId().value()).toBe('Asia/Tbilisi');
        expect(userForm().dirty()).toBe(false);
        expect(patched).not.toHaveBeenCalled();
    });
});

describe('Profile time zone search', () => {
    it('filters city names without changing or dirtying the saved time zone', () => {
        search('NEW YORK');

        expect(optionLabels()).toEqual(['America/New_York']);
        expect(userForm.timeZoneId().value()).toBe('Asia/Tbilisi');
        expect(userForm().dirty()).toBe(false);
        expect(patched).not.toHaveBeenCalled();
    });

    it('restores the selected time zone when a search is cancelled or blurred', () => {
        search('Paris');
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        fixture.detectChanges();

        expect(input.value).toBe('Asia/Tbilisi');
        expect(input.getAttribute('aria-expanded')).toBe('false');

        search('no matching zone');
        expect(document.querySelector('[role="listbox"]')?.textContent).toContain('USER_MANAGE.TIME_ZONE_NO_RESULTS');
        input.dispatchEvent(new FocusEvent('blur'));
        fixture.detectChanges();

        expect(input.value).toBe('Asia/Tbilisi');
        expect(userForm.timeZoneId().value()).toBe('Asia/Tbilisi');
        expect(userForm().dirty()).toBe(false);
        expect(patched).not.toHaveBeenCalled();
    });

    it('commits only the chosen option when selected with the keyboard', () => {
        search('Paris');
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        fixture.detectChanges();

        expect(patched).toHaveBeenCalledExactlyOnceWith({ timeZoneId: 'Europe/Paris' });
        expect(userForm.timeZoneId().value()).toBe('Europe/Paris');
        expect(input.value).toBe('Europe/Paris');
        expect(input.getAttribute('aria-expanded')).toBe('false');
    });

    it('can select with Enter after correcting a search with no matches', () => {
        search('no matching zone');
        search('Paris');
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        fixture.detectChanges();

        expect(patched).toHaveBeenCalledExactlyOnceWith({ timeZoneId: 'Europe/Paris' });
        expect(input.value).toBe('Europe/Paris');
    });

    it('commits a mouse selection without losing it when focus returns to the field', () => {
        search('New York');
        const option = document.querySelector<HTMLButtonElement>('[role="option"]');
        if (option === null) {
            throw new Error('Matching time zone option was not rendered');
        }
        input.dispatchEvent(new FocusEvent('blur', { relatedTarget: option }));
        option.click();
        fixture.detectChanges();

        expect(patched).toHaveBeenCalledExactlyOnceWith({ timeZoneId: 'America/New_York' });
        expect(input.value).toBe('America/New_York');
        expect(document.activeElement).toBe(input);
        expect(input.getAttribute('aria-expanded')).toBe('false');
    });

    it('keeps a saved IANA alias selectable when the browser does not list it', () => {
        userForm.timeZoneId().value.set('Europe/Kyiv');
        fixture.detectChanges();
        search('Kyiv');

        expect(optionLabels()).toEqual(['Europe/Kyiv']);
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        fixture.detectChanges();
        expect(input.value).toBe('Europe/Kyiv');
        expect(patched).not.toHaveBeenCalled();
    });
});

describe('Profile imperial height editing', () => {
    beforeEach(() => {
        userForm.heightCm().value.set(fullHeightCm);
        TestBed.inject(MeasurementSystemService).setSystem('imperial');
        fixture.detectChanges();
        patched.mockClear();
    });

    it('keeps feet while clearing and retyping inches with live parent form feedback', () => {
        editImperialPart(1, '');

        expect(imperialValues()).toEqual(['5', '']);
        expect(userForm.heightCm().value()).toBe(feetOnlyHeightCm);

        editImperialPart(1, '7');

        expect(imperialValues()).toEqual(['5', '7']);
        expect(userForm.heightCm().value()).toBe(fullHeightCm);
        expect(patched).toHaveBeenLastCalledWith({ heightCm: fullHeightCm });
    });

    it('keeps inches while clearing and retyping feet', () => {
        editImperialPart(0, '');

        expect(imperialValues()).toEqual(['', '7']);
        expect(userForm.heightCm().value()).toBe(inchesOnlyHeightCm);

        editImperialPart(0, '5');

        expect(imperialValues()).toEqual(['5', '7']);
        expect(userForm.heightCm().value()).toBe(fullHeightCm);
    });

    it('clears unknown height only when both parts are empty and accepts a parent reset', () => {
        editImperialPart(1, '');
        editImperialPart(0, '');

        expect(imperialValues()).toEqual(['', '']);
        expect(userForm.heightCm().value()).toBeNull();

        userForm.heightCm().value.set(originalHeightCm);
        fixture.detectChanges();

        expect(imperialValues()).toEqual(['5', '6.9']);
    });

    it('replaces an old draft when authoritative metric height changes', () => {
        editImperialPart(0, '');
        userForm.heightCm().value.set(tallerHeightCm);
        fixture.detectChanges();

        expect(imperialValues()).toEqual(['5', '10.9']);

        userForm.heightCm().value.set(inchesOnlyHeightCm);
        fixture.detectChanges();

        expect(imperialValues()).toEqual(['0', '7']);
    });
});

describe('Profile account and measurement defaults', () => {
    it('keeps the saved zone and allows selecting UTC when the browser has no time zone enumeration', () => {
        const saved = Object.getOwnPropertyDescriptor(Intl, 'supportedValuesOf');
        if (saved === undefined) {
            throw new Error('Expected an installed time zone enumeration fixture');
        }
        Object.defineProperty(Intl, 'supportedValuesOf', { configurable: true, value: undefined });
        try {
            userForm.timeZoneId().value.set('Europe/Kyiv');
            fixture.detectChanges();

            search('Kyiv');
            expect(optionLabels()).toEqual(['Europe/Kyiv']);
            expect(patched).not.toHaveBeenCalled();
            search('UTC');
            expect(optionLabels()).toEqual(['UTC']);
            input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
            fixture.detectChanges();

            expect(userForm.timeZoneId().value()).toBe('UTC');
            expect(patched).toHaveBeenCalledExactlyOnceWith({ timeZoneId: 'UTC' });
        } finally {
            Object.defineProperty(Intl, 'supportedValuesOf', saved);
        }
    });

    it('pairs name fields and birth date with gender after the account email', () => {
        const host = fixture.nativeElement as HTMLElement;
        const fields = host.querySelectorAll('[data-profile-settings="personal"] .settings__fields > *');
        expect(Array.from(fields, field => field.getAttribute('data-user-field') ?? field.getAttribute('type') ?? field.localName)).toEqual(
            ['email', 'firstName', 'lastName', 'fd-ui-date-input', 'fd-ui-select'],
        );
    });

    it('handles a nameless account without email and uses returned identity fields as they become available', () => {
        const host = fixture.nativeElement as HTMLElement;
        const title = host.querySelector('.profile-comparison__identity-copy strong');
        userForm.email().value.set(null);
        fixture.detectChanges();

        expect(title?.textContent).toBe('HEADER.USER');
        userForm.email().value.set('profile@example.test');
        fixture.detectChanges();

        expect(title?.textContent).toBe('profile@example.test');
        userForm.firstName().value.set('Mira');
        userForm.lastName().value.set('Lee');
        fixture.detectChanges();

        expect(title?.textContent).toBe('Mira Lee');
    });

    it('stores the entered metric height and clears it when the input is emptied', () => {
        TestBed.inject(MeasurementSystemService).setSystem('metric');
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const heightInput = host.querySelector<HTMLInputElement>('[data-user-field="height"] input');
        if (heightInput === null) {
            throw new Error('Expected the metric height control');
        }

        heightInput.value = String(tallerHeightCm);
        heightInput.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();

        expect(patched).toHaveBeenLastCalledWith({ heightCm: tallerHeightCm });
        expect(userForm.heightCm().value()).toBe(tallerHeightCm);
        heightInput.value = '';
        heightInput.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();

        expect(patched).toHaveBeenLastCalledWith({ heightCm: null });
        expect(userForm.heightCm().value()).toBeNull();
        expect(heightInput.value).toBe('');
    });
});

it('keeps each digit in the imperial weight draft while emitting kilograms', () => {
    const measurements = TestBed.inject(MeasurementSystemService);
    measurements.setSystem('imperial');
    fixture.componentRef.setInput('editing', true);
    fixture.detectChanges();
    const goal = (fixture.nativeElement as HTMLElement).querySelector('[data-profile-goal="desiredWeightKg"] input');
    if (!(goal instanceof HTMLInputElement)) {
        throw new Error('Expected the weight goal field');
    }
    for (const digits of ['1', '15', '150', '150,', '150,3']) {
        goal.value = digits;
        goal.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        expect(goal.value).toBe(digits);
        expect(userForm.desiredWeightKg().value()).toBe(measurements.canonicalWeight(Number(digits.replace(',', '.'))));
    }
    measurements.setSystem('metric');
    fixture.detectChanges();
    expect(goal.value).toBe(String(userForm.desiredWeightKg().value()));
});

function imperialInputs(): HTMLInputElement[] {
    return Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLInputElement>('.profile-comparison__imperial-height input'),
    );
}

function imperialValues(): string[] {
    return imperialInputs().map(control => control.value);
}

function editImperialPart(index: number, value: string): void {
    const control = imperialInputs().at(index);
    if (control === undefined) {
        throw new Error('Imperial height part is not rendered');
    }
    control.value = value;
    control.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
}

function search(query: string): void {
    input.focus();
    input.value = query;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
}

function optionLabels(): string[] {
    return Array.from(document.querySelectorAll('[role="option"]'), option => option.textContent.trim());
}
