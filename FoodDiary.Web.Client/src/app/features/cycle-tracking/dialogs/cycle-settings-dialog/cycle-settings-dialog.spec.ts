import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { ExportService } from '../../../../shared/api/export.service';
import { UserService } from '../../../../shared/api/user.service';
import { DEVELOPMENT_SCREENS, type DevelopmentScreen } from '../../../../shared/development/development-tools';
import { CyclesService } from '../../api/cycles.service';
import { CycleDayFacade } from '../../lib/cycle-day.facade';
import { CycleEpisodeFacade } from '../../lib/cycle-episode.facade';
import { CycleExportFacade } from '../../lib/cycle-export.facade';
import { CycleFactorFacade } from '../../lib/cycle-factor.facade';
import { CycleSettingsFacade } from '../../lib/cycle-settings.facade';
import { CycleTrackingFacade } from '../../lib/cycle-tracking.facade';
import { CycleTrackingStateFacade } from '../../lib/cycle-tracking-state.facade';
import { CycleSettingsDialogComponent } from './cycle-settings-dialog';

const DURATION_FIELD_COUNT = 3;

let fixture: ComponentFixture<CycleSettingsDialogComponent>;
let facade: CycleTrackingFacade;
let publishedScreen: DevelopmentScreen;

beforeEach(() => {
    vi.stubGlobal(
        'matchMedia',
        vi.fn(() => ({ matches: false })),
    );
    TestBed.configureTestingModule({
        imports: [CycleSettingsDialogComponent],
        providers: [
            { provide: UserService, useValue: { user: (): null => null } },
            provideTranslateTesting(),
            CycleTrackingFacade,
            CycleTrackingStateFacade,
            CycleSettingsFacade,
            CycleDayFacade,
            CycleFactorFacade,
            CycleEpisodeFacade,
            CycleExportFacade,
            { provide: CyclesService, useValue: {} },
            { provide: ExportService, useValue: {} },
            {
                provide: DEVELOPMENT_SCREENS,
                useValue: {
                    attach: (screen: DevelopmentScreen) => {
                        publishedScreen = screen;
                        return (): void => {};
                    },
                },
            },
        ],
    });
    facade = TestBed.inject(CycleTrackingFacade);
    fixture = TestBed.createComponent(CycleSettingsDialogComponent);
    fixture.componentRef.setInput('settingsForm', facade.settingsForm);
    fixture.componentRef.setInput('goalOptions', []);
    fixture.componentRef.setInput('reproductiveStateOptions', []);
    fixture.componentRef.setInput('isSaving', false);
    fixture.detectChanges();
});

describe('CycleSettingsDialogComponent preferences', () => {
    it('keeps consent changes and deletion out of cycle settings', () => {
        expect(document.body.querySelector('fd-ui-checkbox')).toBeNull();
        expect(document.body.textContent).not.toContain('CYCLE_TRACKING.DELETE_CYCLE');
        expect(facade.settingsModel()).not.toHaveProperty('fertilitySignalsConsentGranted');
        expect(facade.settingsModel()).not.toHaveProperty('nutritionInsightsConsentGranted');
    });

    it('maps positive switches to stored preferences and tracks the edit', () => {
        const regular = document.body.querySelector('button[aria-label="CYCLE_TRACKING.IS_REGULAR"]');
        const dashboard = document.body.querySelector('button[aria-label="CYCLE_TRACKING.SHOW_ON_DASHBOARD"]');
        assert.instanceOf(regular, HTMLButtonElement);
        assert.instanceOf(dashboard, HTMLButtonElement);
        expect(regular.getAttribute('aria-checked')).toBe('false');
        expect(dashboard.getAttribute('aria-checked')).toBe('true');
        regular.click();
        dashboard.click();
        fixture.detectChanges();
        expect(regular.getAttribute('aria-checked')).toBe('true');
        expect(dashboard.getAttribute('aria-checked')).toBe('false');
        expect(facade.settingsModel()).toMatchObject({ isRegular: true, hideFromDashboard: true });
        expect(publishedScreen.isDirty?.()).toBe(true);
    });

    it('exposes the duration controls on demand and preserves the draft on collapse', () => {
        const control = document.body.querySelector('button[aria-controls="cycle-preference-lengths"]');
        const panel = document.body.querySelector('#cycle-preference-lengths');
        assert.instanceOf(control, HTMLButtonElement);
        assert.instanceOf(panel, HTMLElement);
        expect(panel.hidden).toBe(true);
        control.click();
        fixture.detectChanges();
        expect(panel.hidden).toBe(false);
        expect(control.getAttribute('aria-expanded')).toBe('true');
        const duration = 30;
        facade.settingsForm.averageCycleLength().value.set(duration);
        control.click();
        fixture.detectChanges();
        expect(panel.hidden).toBe(true);
        expect(facade.settingsModel().averageCycleLength).toBe(duration);
    });
});

describe('CycleSettingsDialogComponent errors', () => {
    it('announces an invalid duration and associates it with the input', () => {
        facade.settingsModel.update(model => ({ ...model, averageCycleLength: 28.5 }));
        facade.settingsForm.averageCycleLength().markAsTouched();
        fixture.detectChanges();
        const element = document.body;
        const input = element.querySelector('input[type=number]');
        const alert = element.querySelector('[role=alert]');
        expect(alert?.textContent).toContain('CYCLE_TRACKING.AVG_LENGTH_ERROR');
        expect(input?.getAttribute('aria-invalid')).toBe('true');
        expect(input?.getAttribute('aria-describedby')).toContain(alert?.id);
        facade.settingsModel.update(model => ({ ...model, averageCycleLength: 28 }));
        fixture.detectChanges();
        expect(element.querySelector('[role=alert]')).toBeNull();
    });

    it('announces a failed save while preserving the settings controls', () => {
        fixture.componentRef.setInput('error', 'CYCLE_TRACKING.SAVE_SETTINGS_FAILED');
        fixture.detectChanges();
        const element = document.body;
        expect(element.querySelector('[role=alert]')?.textContent).toContain('CYCLE_TRACKING.SAVE_SETTINGS_FAILED');
        expect(element.querySelectorAll('input[type=number]')).toHaveLength(DURATION_FIELD_COUNT);
        expect(element.querySelector('button[type=submit]')?.hasAttribute('disabled')).toBe(false);
    });
});

describe('CycleSettingsDialogComponent pending actions', () => {
    it('blocks dismissal while saving', () => {
        const closed = vi.fn();
        fixture.componentInstance.closed.subscribe(closed);
        const element = document.body;
        const cancel = Array.from(element.querySelectorAll('button')).find(button => button.textContent.includes('COMMON.CANCEL'));
        const dismiss = element.querySelector('.fd-ui-dialog__close-button');
        assert.instanceOf(cancel, HTMLButtonElement);
        assert.instanceOf(dismiss, HTMLButtonElement);
        expect(dismiss.disabled).toBe(false);

        fixture.componentRef.setInput('isSaving', true);
        cancel.click();
        expect(closed).not.toHaveBeenCalled();

        fixture.detectChanges();
        expect(cancel.disabled).toBe(true);
        expect(dismiss.disabled).toBe(true);
        expect(element.querySelector('form')?.getAttribute('aria-busy')).toBe('true');
        fixture.componentRef.setInput('isSaving', false);
        fixture.detectChanges();
        expect(dismiss.disabled).toBe(false);
        cancel.click();
        expect(closed).toHaveBeenCalledOnce();
    });
});

describe('Cycle settings development capability', () => {
    const draft = { averageCycleLength: 29, averagePeriodLength: 6, lutealLength: 13 };

    it('fills the actual numeric form while exposing only allowlisted state', () => {
        const original = { ...facade.settingsModel() };
        publishedScreen.fillDraft?.(draft);
        fixture.detectChanges();
        expect(facade.settingsModel()).toEqual({ ...original, ...draft });
        expect(publishedScreen.isDirty?.()).toBe(true);
        expect(publishedScreen.read()).toMatchObject({
            values: draft,
            valid: true,
            fields: {
                averageCycleLength: { min: 18, max: 60, step: 1, unit: 'days' },
            },
        });
        expect(publishedScreen.read()).not.toHaveProperty('cycleTrackingConsentGranted');
        expect(JSON.stringify(publishedScreen.read())).not.toMatch(/notes|fertilitySignals|nutritionInsights/);
        publishedScreen.clearDraft?.();
        expect(facade.settingsModel()).toEqual(original);
        expect(publishedScreen.isDirty?.()).toBe(false);
    });

    it.each([
        { ...draft, averageCycleLength: 17 },
        { ...draft, averagePeriodLength: 0 },
        { ...draft, lutealLength: 13.5 },
        { ...draft, nutritionInsightsConsentGranted: true },
    ])('refuses invalid or extra draft fields atomically: %j', invalid => {
        const original = { ...facade.settingsModel() };
        expect(() => publishedScreen.fillDraft?.(invalid)).toThrow();
        expect(facade.settingsModel()).toEqual(original);
        expect(publishedScreen.isDirty?.()).toBe(false);
    });

    it('preserves other settings edited through the interface when discard is requested', () => {
        publishedScreen.fillDraft?.(draft);
        facade.settingsModel.update(value => ({ ...value, isRegular: true }));
        expect(() => publishedScreen.clearDraft?.()).toThrow('Other settings changed');
        expect(facade.settingsModel()).toMatchObject({ ...draft, isRegular: true });
    });

    it('reports actual validation errors and refuses tools while saving', () => {
        facade.settingsModel.update(value => ({ ...value, averageCycleLength: 61 }));
        expect(publishedScreen.read()).toMatchObject({
            valid: false,
            fields: {
                averageCycleLength: { errors: ['max'], validationMessage: 'CYCLE_TRACKING.AVG_LENGTH_ERROR' },
            },
        });
        fixture.componentRef.setInput('isSaving', true);
        fixture.detectChanges();
        expect(() => publishedScreen.fillDraft?.(draft)).toThrow('busy');
        expect(() => publishedScreen.clearDraft?.()).toThrow('busy');
    });
});

afterEach(() => vi.unstubAllGlobals());
