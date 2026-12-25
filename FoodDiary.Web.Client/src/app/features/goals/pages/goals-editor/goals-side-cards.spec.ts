import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { MeasurementSystemService } from '../../../../shared/measurements/measurement-system.service';
import { GoalsSideCardsComponent } from './goals-side-cards';

const WATER_ML = 2000;
const CUSTOM_ML = 2100;
const HALF_GLASS_ML = 125;
const PRESET_COUNT = 3;

describe('GoalsSideCardsComponent', () => {
    let fixture: ComponentFixture<GoalsSideCardsComponent>;
    let host: HTMLElement;

    beforeEach(() => {
        TestBed.configureTestingModule({ imports: [GoalsSideCardsComponent], providers: [provideTranslateTesting({ lang: 'en' })] });
        fixture = TestBed.createComponent(GoalsSideCardsComponent);
        fixture.componentRef.setInput('water', WATER_ML);
        fixture.componentRef.setInput('waterIncomplete', false);
        fixture.componentRef.setInput('bodyTargets', { weight: 75, waist: 86 });
        fixture.componentRef.setInput('invalidBodyTargets', { weight: false, waist: false });
        fixture.componentRef.setInput('currentBody', { weight: 80, waist: 80 });
        fixture.detectChanges();
        host = fixture.nativeElement as HTMLElement;
    });

    it('shows exact servings and marks the matching water shortcut only', () => {
        const buttons = host.querySelectorAll('.goals-editor-quick-values button');
        expect(buttons).toHaveLength(PRESET_COUNT);
        expect(requiredItem(buttons, 1).getAttribute('aria-pressed')).toBe('true');
        expect(host.querySelector('.water__servings')?.textContent).toContain('8 × 250');
        expect(host.querySelector('.water__servings span:not([hidden])')).toBeNull();
        fixture.componentRef.setInput('water', CUSTOM_ML);
        fixture.detectChanges();
        expect(host.querySelector('.water__servings')?.textContent).toContain('8 × 250 GENERAL.UNITS.ML');
        expect(host.querySelector('.water__servings span')?.textContent).toContain('+ 100 GENERAL.UNITS.ML');
        expect(host.querySelector('.goals-editor-quick-values [aria-pressed="true"]')).toBeNull();
    });

    it('shows the remainder of a custom volume without changing the target', () => {
        const customWater = 4108;
        fixture.componentRef.setInput('water', customWater);
        fixture.detectChanges();
        expect(host.querySelector('.water__servings')?.textContent).toContain('16 × 250');
        expect(host.querySelector('.water__servings span')?.textContent).toContain('+ 108');
        expect(host.querySelector<HTMLInputElement>('#goals-editor-water')?.valueAsNumber).toBe(customWater);
    });

    it.each([0, -1, HALF_GLASS_ML])('skips the glass breakdown for %s ml', amount => {
        fixture.componentRef.setInput('water', amount);
        fixture.detectChanges();
        expect(host.querySelector('.water__servings')).toBeNull();
    });

    it('hides the previous breakdown while a water amount is incomplete', () => {
        fixture.componentRef.setInput('waterIncomplete', true);
        fixture.detectChanges();
        expect(host.querySelector('.water__servings')).toBeNull();
        expect(host.querySelector('#goals-editor-water-error')).not.toBeNull();
    });

    it('shows signed distances and updates both sides when switching units', () => {
        const distances = host.querySelectorAll('.body__target small:not([hidden])');
        expect(distances).toHaveLength(2);
        expect(requiredItem(distances, 0).textContent).toContain('−5 GENERAL.UNITS.KG');
        expect(requiredItem(distances, 1).textContent).toContain('+6 GENERAL.UNITS.CM');
        TestBed.inject(MeasurementSystemService).setSystem('imperial');
        fixture.detectChanges();
        expect(host.querySelector('.body__current')?.textContent).toContain('176.37 GENERAL.UNITS.LB');
        expect(requiredItem(distances, 0).textContent).toContain('−11.02 GENERAL.UNITS.LB');
        expect(requiredItem(distances, 1).textContent).toContain('+2.36 GENERAL.UNITS.IN');
    });

    it('distinguishes reached goals from missing current measurements and unset targets', () => {
        fixture.componentRef.setInput('currentBody', { weight: 75, waist: null });
        fixture.detectChanges();
        const reached = host.querySelectorAll('.body__target small:not([hidden])');
        expect(reached).toHaveLength(1);
        expect(requiredItem(reached, 0).textContent).toContain('GOALS_PAGE.SIDE.REACHED');
        fixture.componentRef.setInput('bodyTargets', { weight: 0, waist: 0 });
        fixture.detectChanges();
        expect(host.querySelectorAll('.unset:not([hidden])')).toHaveLength(2);
        expect(host.querySelector('.body__target small:not([hidden])')).toBeNull();
    });
});
