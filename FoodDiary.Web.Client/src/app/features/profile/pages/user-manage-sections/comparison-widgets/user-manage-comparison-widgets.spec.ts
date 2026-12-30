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
let patched: Mock<(patch: Partial<UserFormValues>) => void>;
const originalScrollIntoView = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');
const originalHeightCm = 170;
const fullHeightCm = 170.2;
const feetOnlyHeightCm = 152.4;
const inchesOnlyHeightCm = 17.8;
const tallerHeightCm = 180;
const invalidHeightCm = 301;
const weightKg = 64;

beforeEach(() => {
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
    fixture.componentRef.setInput('savedProfile', userForm().value());
    for (const name of ['genderOptions', 'languageOptions', 'activityLevelOptions']) {
        fixture.componentRef.setInput(name, []);
    }
    fixture.componentRef.setInput('currentWeight', null);
    fixture.componentRef.setInput('currentWaist', null);
    fixture.componentRef.setInput('notificationsStatus', 'USER_MANAGE.NOTIFICATIONS_ACCOUNT_STATUS_DISABLED');
    patched = vi.fn();
    fixture.componentInstance.userFormPatch.subscribe(patch => {
        patched(patch);
        if ('timeZoneId' in patch && patch.timeZoneId !== undefined) {
            userForm.timeZoneId().value.set(patch.timeZoneId);
        }
        if ('desiredWeightKg' in patch && patch.desiredWeightKg !== undefined) {
            userForm.desiredWeightKg().value.set(patch.desiredWeightKg);
        }
        if ('desiredWaistCm' in patch && patch.desiredWaistCm !== undefined) {
            userForm.desiredWaistCm().value.set(patch.desiredWaistCm);
        }
        if ('heightCm' in patch && patch.heightCm !== undefined) {
            userForm.heightCm().value.set(patch.heightCm);
        }
    });
    fixture.detectChanges();
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    if (originalScrollIntoView === undefined) {
        Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    } else {
        Object.defineProperty(Element.prototype, 'scrollIntoView', originalScrollIntoView);
    }
});

describe('Profile navigation', () => {
    it.each([
        ['desiredWeightKg', '/weight-history'],
        ['desiredWaistCm', '/waist-history'],
    ])('keeps the history chevron inside the link and separate from the %s editor', (field, route) => {
        const host = fixture.nativeElement as HTMLElement;
        const pair = host.querySelector(`.metrics__pair[data-kind="${field}"]`);
        if (!(pair instanceof HTMLElement)) {
            throw new Error(`Expected a measurement and goal for ${field}`);
        }
        const history = pair.querySelector('a');
        const goal = pair.querySelector('button');
        if (!(history instanceof HTMLAnchorElement) || !(goal instanceof HTMLButtonElement)) {
            throw new Error('Expected a history link and an inline goal button');
        }
        expect(history.getAttribute('href')).toBe(route);
        expect(history.querySelector('fd-ui-icon[name="chevron_right"][aria-hidden="true"]')).toBeInstanceOf(HTMLElement);
        expect(pair.querySelectorAll('fd-ui-icon[name="chevron_right"]')).toHaveLength(1);
        expect(pair.querySelector('fd-ui-icon[name="arrow_forward"]')).toBeNull();
        goal.click();
        fixture.detectChanges();
        expect(host.querySelector(`.metrics__editor:not([inert]) [data-profile-goal="${field}"] input`)).toBeInstanceOf(HTMLInputElement);
    });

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

describe('Profile time zone selection', () => {
    it('keeps the quick choices visible and closes the dropdown with its section without committing a search', () => {
        const host = fixture.nativeElement as HTMLElement;
        const section = host.querySelector<HTMLDetailsElement>('[data-profile-settings="locale"]');
        if (section === null) {
            throw new Error('Expected locale settings');
        }
        section.open = true;
        section.querySelector<HTMLButtonElement>('.zone-picker__trigger')?.click();
        fixture.detectChanges();
        expect(document.querySelector('.zone-picker__panel input')).toBeTruthy();
        expect(section.querySelector('fd-locale-choices')).toBeTruthy();
        section.open = false;
        section.dispatchEvent(new Event('toggle'));
        fixture.detectChanges();
        expect(section.querySelector('fd-locale-choices')).toBeTruthy();
        expect(document.querySelector('.zone-picker__panel')).toBeNull();
        expect(userForm.timeZoneId().value()).toBe('Asia/Tbilisi');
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

describe('Profile unit previews', () => {
    it('labels unit examples and replaces them with real measurements without mixing the two', () => {
        const host = fixture.nativeElement as HTMLElement;
        const choices = host.querySelector('fd-locale-choices');
        const metric = choices?.querySelector('[data-locale-choice="metric"]');
        const imperial = choices?.querySelector('[data-locale-choice="imperial"]');
        if (!(choices instanceof HTMLElement) || !(metric instanceof HTMLButtonElement) || !(imperial instanceof HTMLButtonElement)) {
            throw new Error('Expected both measurement choices');
        }
        expect(choices.textContent).toContain('USER_MANAGE.COMPARISON.UNIT_EXAMPLE');
        expect(metric.textContent).toContain('75');
        expect(metric.textContent).toContain('80');

        fixture.componentRef.setInput('currentWeight', weightKg);
        fixture.detectChanges();
        expect(choices.textContent).not.toContain('USER_MANAGE.COMPARISON.UNIT_EXAMPLE');
        expect(metric.textContent).toContain('64');
        expect(metric.textContent).not.toContain('80');
        expect(imperial.textContent).toMatch(/141[.,]1/);
        expect(imperial.textContent).toContain('—');

        const waistCm = 73.5;
        fixture.componentRef.setInput('currentWaist', waistCm);
        fixture.detectChanges();
        expect(metric.textContent).toMatch(/73[.,]5/);
        expect(imperial.textContent).toMatch(/28[.,]94/);
        expect(imperial.textContent).not.toContain('—');
    });
});

describe('Profile account and measurement defaults', () => {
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

    it('keeps the last saved completion step through invalid and uncommitted height edits', () => {
        const host = fixture.nativeElement as HTMLElement;
        userForm.birthDate().value.set('1990-02-01');
        userForm.gender().value.set(Gender.Female);
        userForm.activityLevel().value.set('LIGHT');
        fixture.componentRef.setInput('savedProfile', userForm().value());
        fixture.componentRef.setInput('currentWeight', weightKg);
        for (const height of [invalidHeightCm, originalHeightCm]) {
            userForm.heightCm().value.set(height);
            fixture.detectChanges();
            expect(host.querySelector('.cover__ring-trigger')?.textContent).toContain('80%');
            expect(host.querySelector('.cover__action button')?.textContent).toContain('USER_MANAGE.COVER.HEIGHT');
        }

        fixture.componentRef.setInput('savedProfile', userForm().value());
        fixture.detectChanges();
        expect(host.querySelector('.cover__ring-trigger')?.textContent).toContain('100%');
        expect(host.querySelector('.cover__action a')?.getAttribute('href')).toBe('/goals');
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

describe('Profile completion shortcuts', () => {
    function advance(): void {
        fixture.componentRef.setInput('savedProfile', userForm().value());
        fixture.detectChanges();
        const button = (fixture.nativeElement as HTMLElement).querySelector('.cover__action button');
        if (!(button instanceof HTMLButtonElement)) {
            throw new Error('Expected the next profile step');
        }
        button.click();
        fixture.detectChanges();
    }

    it('opens the relevant personal field and then switches to metric editing', () => {
        const host = fixture.nativeElement as HTMLElement;
        fixture.componentRef.setInput('genderOptions', [{ label: 'Female', value: Gender.Female }]);
        advance();
        expect(document.activeElement).toBe(personalInput('fd-ui-date-input'));
        userForm.birthDate().value.set('1990-02-01');
        advance();
        expect(document.activeElement).toBe(host.querySelector('[data-profile-gender] button'));
        userForm.gender().value.set(Gender.Female);
        advance();
        expect(document.activeElement).toBe(host.querySelector('[data-profile-height-field] input'));
    });

    it('opens the activity selector for the last missing personal detail', async () => {
        fixture.componentRef.setInput('activityLevelOptions', [{ label: 'Light', value: 'LIGHT' }]);
        userForm.birthDate().value.set('1990-02-01');
        userForm.gender().value.set(Gender.Female);
        userForm.heightCm().value.set(originalHeightCm);
        advance();
        await fixture.whenStable();
        expect(document.querySelector('[role="option"]')?.textContent).toContain('Light');
    });

    it('uses a short label for the minimal activity level', () => {
        const label = (fixture.nativeElement as HTMLElement).querySelector('.metrics__activity b');
        userForm.activityLevel().value.set('MINIMAL');
        fixture.detectChanges();
        expect(label?.textContent).toContain('USER_MANAGE.METRICS.MINIMAL');
        userForm.activityLevel().value.set('LIGHT');
        fixture.detectChanges();
        expect(label?.textContent).toContain('USER_MANAGE.ACTIVITY_LEVEL_OPTIONS.LIGHT');
    });
});

it('converts waist goals from inches while keeping daily goals and cleared values in their own units', () => {
    const measurements = TestBed.inject(MeasurementSystemService);
    measurements.setSystem('imperial');
    const waistCm = 80;
    const inches = 32;
    const calories = 1920;
    userForm.desiredWaistCm().value.set(waistCm);
    userForm.dailyCalorieTarget().value.set(calories);
    fixture.componentRef.setInput('editing', true);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const waist = host.querySelector('[data-profile-goal="desiredWaistCm"] input');
    const target = host.querySelector('[data-profile-goal="dailyCalorieTarget"] input');
    if (!(waist instanceof HTMLInputElement) || !(target instanceof HTMLInputElement)) {
        throw new Error('Expected waist and calorie goals');
    }
    expect(Number(waist.value.replace(',', '.'))).toBe(measurements.displayLength(waistCm, 1));
    expect(target.value).toBe(String(calories));
    type(waist, String(inches));
    expect(patched).toHaveBeenLastCalledWith({ desiredWaistCm: measurements.canonicalLength(inches) });
    type(waist, '');
    expect(patched).toHaveBeenLastCalledWith({ desiredWaistCm: null });
    type(target, '2000');
    expect(patched).toHaveBeenLastCalledWith({ dailyCalorieTarget: 2000 });
});

describe('Scrolling between profile sections', () => {
    function sections(): { previous: HTMLDetailsElement; next: HTMLElement } {
        const host = fixture.nativeElement as HTMLElement;
        const previous = host.querySelector('details[data-profile-settings="personal"]');
        const next = host.querySelector('details[data-profile-settings="security"] > summary');
        if (!(previous instanceof HTMLDetailsElement) || !(next instanceof HTMLElement)) {
            throw new Error('Expected two settings sections');
        }
        previous.open = true;
        return { previous, next };
    }

    it('keeps switching sections when resize observation is unavailable', () => {
        vi.stubGlobal('ResizeObserver', undefined);
        const { previous, next } = sections();
        next.click();
        expect(previous.open).toBe(false);
    });

    it('keeps the next heading visible while the previous panel collapses and releases the observer', () => {
        const { previous, next } = sections();
        const disconnect = vi.fn();
        const listeners = new Map<Element, () => void>();
        vi.stubGlobal(
            'ResizeObserver',
            class {
                public disconnect = disconnect;
                public constructor(private readonly callback: () => void) {}
                public observe(element: Element): void {
                    listeners.set(element, this.callback);
                }
            },
        );
        const scroll = vi.fn();
        Object.defineProperty(next, 'scrollIntoView', { value: scroll });
        Object.defineProperty(previous, 'clientHeight', { configurable: true, value: 1 });
        vi.spyOn(next, 'getBoundingClientRect').mockReturnValueOnce(new DOMRect(0, -1)).mockReturnValue(new DOMRect());
        next.click();
        const resize = listeners.get(previous);
        if (resize === undefined) {
            throw new Error('Expected to observe the closing section');
        }
        resize();
        expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
        expect(disconnect).not.toHaveBeenCalled();
        Object.defineProperty(previous, 'clientHeight', { value: 0 });
        resize();
        expect(disconnect).toHaveBeenCalledOnce();
        expect(scroll).toHaveBeenCalledOnce();
    });

    it('skips scroll adjustment if the closing panel no longer has a heading', () => {
        const { previous, next } = sections();
        const observe = vi.fn();
        vi.stubGlobal(
            'ResizeObserver',
            class {
                public observe = observe;
            },
        );
        previous.querySelector('summary')?.remove();
        next.click();
        expect(previous.open).toBe(false);
        expect(observe).not.toHaveBeenCalled();
    });
});

it('focuses the selected daily goal when opening the metrics editor', () => {
    const host = fixture.nativeElement as HTMLElement;
    const goal = host.querySelector('button[data-kind="dailyCalorieTarget"]');
    if (!(goal instanceof HTMLButtonElement)) {
        throw new Error('Expected the calorie target button');
    }
    goal.click();
    fixture.detectChanges();
    expect(document.activeElement).toBe(host.querySelector('[data-profile-goal="dailyCalorieTarget"] input'));
});
