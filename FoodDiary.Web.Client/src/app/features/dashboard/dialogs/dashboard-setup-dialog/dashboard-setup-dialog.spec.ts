import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { FD_UI_DIALOG_DATA, FdUiDialogRef } from 'fd-ui-kit';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { MeasurementSystemService } from '../../../../shared/measurements/measurement-system.service';
import { calendarDate } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import type { User } from '../../../../shared/models/user.data';
import type { WeightEntry } from '../../../../shared/models/weight-entry.data';
import { DashboardSetupFormFacade } from '../../lib/dashboard-setup-form.facade';
import { DashboardSetupSaveFacade } from '../../lib/dashboard-setup-save.facade';
import { DashboardSetupDraft, GOALS_STEP, type SetupStep } from '../../models/dashboard-setup';
import { DashboardSetupDialogComponent } from './dashboard-setup-dialog';

const DAY = '2026-12-28';
const CALORIES = 2122;
const TARGET = 2000;
const WEIGHT = 64;
const OWNER: User = {
    id: entityId<'user'>('dashboard-owner'),
    email: null,
    hasPassword: false,
    isActive: true,
    isEmailConfirmed: true,
    pushNotificationsEnabled: false,
    fastingPushNotificationsEnabled: false,
    socialPushNotificationsEnabled: false,
    fastingCheckInReminderHours: 8,
    fastingCheckInFollowUpReminderHours: 2,
};
const PROFILE: User = {
    ...OWNER,
    gender: 'F',
    birthDate: calendarDate('1994-05-18'),
    activityLevel: 'MODERATE',
    heightCm: 168,
    weightKg: WEIGHT,
};
const ENTRY: WeightEntry = {
    id: entityId<'weight-entry'>('today'),
    userId: OWNER.id,
    date: calendarDate(DAY),
    revision: 'known',
    weightKg: WEIGHT,
};

class SetupDialog {
    public readonly close = vi.fn();
    public readonly save = { busy: signal(false), applyAsync: vi.fn<DashboardSetupSaveFacade['applyAsync']>().mockResolvedValue(true) };
    public readonly draft: DashboardSetupDraft;
    public readonly fixture: ComponentFixture<DashboardSetupDialogComponent>;
    public readonly form: DashboardSetupFormFacade;
    public readonly host: HTMLElement;

    public constructor(user: User = PROFILE, step: SetupStep = 1, todayEntry: WeightEntry | null = null, imperial = false) {
        this.draft = new DashboardSetupDraft(user, DAY, { latest: todayEntry, todayEntry }, step);
        this.draft.openedAt.setTime(Date.parse(DAY));
        TestBed.configureTestingModule({
            imports: [DashboardSetupDialogComponent],
            providers: [
                provideTranslateTesting(),
                { provide: FD_UI_DIALOG_DATA, useValue: this.draft },
                { provide: FdUiDialogRef, useValue: { close: this.close } },
            ],
        }).overrideProvider(DashboardSetupSaveFacade, { useValue: this.save });
        if (imperial) {
            TestBed.inject(MeasurementSystemService).setSystem('imperial');
        }
        this.fixture = TestBed.createComponent(DashboardSetupDialogComponent);
        this.form = this.fixture.debugElement.injector.get(DashboardSetupFormFacade);
        this.host = this.fixture.nativeElement as HTMLElement;
        this.fixture.detectChanges();
    }

    public click(selector: string): void {
        const control = this.host.querySelector(selector);
        if (!(control instanceof HTMLButtonElement)) {
            throw new Error(`Missing button ${selector}`);
        }
        control.click();
        this.fixture.detectChanges();
    }

    public primary(): void {
        this.click('.guide__actions fd-ui-button:last-child button');
    }

    public secondary(): void {
        this.click('.guide__actions fd-ui-button:first-child button');
    }
}

describe('Dashboard setup navigation', () => {
    it('reviews measurements, calculates a maintenance target and retains custom edits when switching modes', async () => {
        const dialog = new SetupDialog();
        const { host, form, save, draft, close } = dialog;
        expect(host.querySelector('.guide__profile')).toBeInstanceOf(HTMLElement);
        expect(host.textContent).toContain('DASHBOARD.GUIDE.MANUAL');
        dialog.primary();
        expect(host.ownerDocument.activeElement).toBe(host.querySelector('.guide__steps'));
        expect(host.textContent).toContain('DASHBOARD.GUIDE.NEW_WEIGHT');
        expect(host.querySelectorAll('.guide__done')).toHaveLength(1);
        dialog.primary();
        expect(host.textContent).toContain('DASHBOARD.GUIDE.MAINTAIN');
        expect(host.querySelectorAll('.guide__done')).toHaveLength(2);
        expect(form.calories()).toBe(CALORIES);
        dialog.click('[value="custom"]');
        expect(form.fields.customCalories().value()).toBe(CALORIES);
        form.fields.customCalories().value.set(TARGET);
        dialog.click('[value="estimate"]');
        expect(form.calories()).toBe(CALORIES);
        dialog.click('[value="custom"]');
        expect(form.calories()).toBe(TARGET);
        expect(host.querySelector('[data-macro="proteins"] strong')?.textContent).toContain('150');
        dialog.primary();
        await dialog.fixture.whenStable();
        expect(save.applyAsync).toHaveBeenCalledExactlyOnceWith(draft, TARGET);
        expect(draft.values().customCalories).toBe(TARGET);
        expect(close).toHaveBeenCalledExactlyOnceWith(true);
    });

    it('distinguishes reusing today’s weight from updating it and navigates back through the completed steps', () => {
        const dialog = new SetupDialog(PROFILE, 2, ENTRY);
        const { host, form } = dialog;
        expect(host.textContent).toContain('DASHBOARD.GUIDE.REUSE_WEIGHT');
        dialog.click('[aria-label="WEIGHT_TREND_CARD.MORE"]');
        const increased = 64.1;
        expect(form.fields.weightKg().value()).toBe(increased);
        expect(host.textContent).toContain('DASHBOARD.GUIDE.UPDATE_WEIGHT');
        dialog.click('[aria-label="WEIGHT_TREND_CARD.LESS"]');
        expect(form.fields.weightKg().value()).toBe(WEIGHT);
        dialog.primary();
        dialog.secondary();
        expect(form.step()).toBe(2);
        dialog.secondary();
        expect(form.step()).toBe(1);
    });

    it('skips an incomplete profile without marking steps done and returns straight to the profile', () => {
        const dialog = new SetupDialog(OWNER);
        const { form, host, save } = dialog;
        expect(form.fields().invalid()).toBe(true);
        dialog.primary();
        expect(form.step()).toBe(1);
        dialog.secondary();
        expect(host.textContent).toContain('DASHBOARD.GUIDE.MANUAL_HINT');
        expect(host.querySelectorAll('.guide__done')).toHaveLength(0);
        expect(host.querySelector('[role="radiogroup"]')).toBeNull();
        expect(host.querySelector('[data-macro="proteins"] strong')?.textContent).toContain('—');
        dialog.primary();
        expect(save.applyAsync).not.toHaveBeenCalled();
        dialog.secondary();
        expect(form.step()).toBe(1);
        expect(form.draft.skipped()).toBe(false);
    });
});

describe('Dashboard setup confirmation', () => {
    it('offers the existing target when a calculation is unavailable', () => {
        const dialog = new SetupDialog({ ...PROFILE, gender: 'O', dailyCalorieTarget: TARGET }, 2);
        dialog.primary();
        expect(dialog.host.textContent).toContain('DASHBOARD.GUIDE.NO_CALC');
        expect(dialog.form.calories()).toBe(TARGET);
        expect(dialog.host.querySelector('[role="radiogroup"]')).toBeNull();
    });

    it('prevents a stale estimate and a repeated submit during saving from reaching the writer', () => {
        const dialog = new SetupDialog(OWNER, GOALS_STEP);
        expect(dialog.form.calories()).toBeNull();
        expect(dialog.form.fields().invalid()).toBe(false);
        dialog.primary();
        expect(dialog.save.applyAsync).not.toHaveBeenCalled();
        dialog.form.choose('custom');
        dialog.form.fields.customCalories().value.set(TARGET);
        dialog.save.busy.set(true);
        dialog.fixture.detectChanges();
        const form = dialog.host.querySelector('form');
        if (!(form instanceof HTMLFormElement)) {
            throw new Error('Expected the setup form.');
        }
        expect(form.hasAttribute('inert')).toBe(true);
        form.requestSubmit();
        expect(dialog.save.applyAsync).not.toHaveBeenCalled();
    });

    it('keeps a partly saved target locked and retries without losing the pending draft', async () => {
        const dialog = new SetupDialog(PROFILE, GOALS_STEP);
        const { save, form, close, draft, fixture, host } = dialog;
        save.applyAsync.mockResolvedValueOnce(false);
        dialog.primary();
        draft.appliedCalories.set(CALORIES);
        await fixture.whenStable();
        fixture.detectChanges();
        expect(close).not.toHaveBeenCalled();
        expect(host.textContent).toContain('DASHBOARD.GUIDE.RETRY_HINT');
        expect(host.textContent).toContain('ERRORS.RETRY');
        expect(host.querySelector('[role="radiogroup"]')).toBeNull();
        form.choose('custom');
        form.goTo(1);
        expect(form.mode()).toBe('estimate');
        expect(form.step()).toBe(GOALS_STEP);
        dialog.primary();
        await fixture.whenStable();
        expect(save.applyAsync).toHaveBeenCalledTimes(2);
        expect(save.applyAsync).toHaveBeenLastCalledWith(draft, CALORIES);
        expect(close).toHaveBeenCalledExactlyOnceWith(true);
    });
});

describe('Dashboard setup fields', () => {
    it('requires a valid date, gender and activity level before estimating', () => {
        const { form, draft } = new SetupDialog();
        form.fields.gender().value.set(null);
        expect(form.estimate()).toBeNull();
        form.fields.gender().value.set('F');
        form.fields.activityLevel().value.set(null);
        expect(form.estimate()).toBeNull();
        form.fields.activityLevel().value.set('MODERATE');
        form.invalidDate.set(true);
        expect(form.fields.birthDate().invalid()).toBe(true);
        expect(form.estimate()).toBeNull();
        form.remember();
        expect(draft.values().birthDate).toBeNull();
    });

    it('preserves exact metric values behind rounded imperial fields, converts changes and remembers clears', () => {
        const { form, draft, fixture } = new SetupDialog(PROFILE, 1, null, true);
        const height = form.fields.heightCm().value;
        const weight = form.fields.weightKg().value;
        const initialInches = 66.14;
        const initialPounds = 141.1;
        expect(height()).toBe(initialInches);
        expect(weight()).toBe(initialPounds);
        form.remember();
        expect(draft.values()).toMatchObject({ heightCm: 168, weightKg: WEIGHT });
        const inches = 70;
        const pounds = 150;
        height.set(inches);
        weight.set(pounds);
        form.remember();
        expect(draft.values()).toMatchObject({ heightCm: 177.8, weightKg: 68.04 });
        height.set(null);
        weight.set(null);
        fixture.destroy();
        expect(draft.values()).toMatchObject({ heightCm: null, weightKg: null });
    });

    it('focuses an empty weight, rejects non-finite and over-precise values and clamps the stepper', () => {
        const dialog = new SetupDialog(OWNER, 2);
        const { form, host } = dialog;
        const weight = form.fields.weightKg();
        dialog.click('[aria-label="WEIGHT_TREND_CARD.MORE"]');
        expect(host.ownerDocument.activeElement).toBe(host.querySelector('.guide__weight input'));
        weight.value.set(Number.POSITIVE_INFINITY);
        expect(weight.invalid()).toBe(true);
        form.adjustWeight(-1);
        expect(weight.value()).toBe(Number.POSITIVE_INFINITY);
        const tooPrecise = 65.111;
        weight.value.set(tooPrecise);
        expect(weight.invalid()).toBe(true);
        weight.value.set(1);
        form.adjustWeight(-1);
        expect(weight.value()).toBe(1);
    });

    const fractionalTarget = 1420.5;
    const excessiveTarget = 100001;
    it.each([null, 0, fractionalTarget, excessiveTarget])('prevents invalid manual targets (%s) from producing macros', target => {
        const { form } = new SetupDialog();
        form.goTo(GOALS_STEP);
        form.fields.customCalories().value.set(target);
        expect(form.fields.customCalories().invalid()).toBe(true);
        expect(form.macros()).toBeNull();
        expect(form.calories()).toBeNull();
    });

    it('disables the manual field after the reviewed goal is confirmed', () => {
        const { form, draft } = new SetupDialog(PROFILE);
        form.goTo(GOALS_STEP);
        form.fields.customCalories().value.set(TARGET);
        expect(form.fields.customCalories().disabled()).toBe(false);
        draft.appliedCalories.set(TARGET);
        expect(form.fields.customCalories().disabled()).toBe(true);
    });
});
