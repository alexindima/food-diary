import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { describe, expect, it } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { MeasurementSystemService } from '../../../../shared/measurements/measurement-system.service';
import type { StatisticsMeasures } from '../../models/statistics-report';
import { StatisticsBodyTrendCardComponent } from './statistics-body-trend-card';

const PLACEHOLDER_COUNT = 9;

function setup(
    data: StatisticsMeasures,
    loading = false,
): { root: HTMLElement; fixture: ComponentFixture<StatisticsBodyTrendCardComponent> } {
    TestBed.configureTestingModule({
        imports: [StatisticsBodyTrendCardComponent],
        providers: [provideTranslateTesting(), provideRouter([])],
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', {
        GENERAL: { UNITS: { KG: 'kg', CM: 'cm', LB: 'lb', IN: 'in', ML: 'ml' } },
        STATISTICS: { PANELS: { PERIOD_CHANGE: 'Change {{delta}} {{unit}}' } },
    });
    translate.use('en');
    TestBed.inject(MeasurementSystemService).setSystem('metric');
    const fixture = TestBed.createComponent(StatisticsBodyTrendCardComponent);
    fixture.componentRef.setInput('data', data);
    fixture.componentRef.setInput('loading', loading);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    return { root, fixture };
}

describe('StatisticsBodyTrendCardComponent', () => {
    it('averages recorded water only, keeps gaps and links each body measure to its own history', () => {
        const start = { weight: 79, waist: 89, water: 350 };
        const end = { weight: 77, waist: 90, water: 650 };
        const { root } = setup({
            weight: [start.weight, null, end.weight],
            waist: [start.waist, end.waist, null],
            water: [start.water, null, end.water],
        });
        expect(root.querySelector('[data-measure="water"]')?.textContent).toContain('500 ml');
        expect(root.querySelector('[data-measure="water"] path')?.getAttribute('d')).toMatch(/^M[^L]+M[^L]+$/u);
        expect(root.querySelector('[data-measure="weight"]')?.textContent).toContain('77 kg');
        expect(root.querySelector('[data-measure="weight"]')?.textContent).toContain('Change −2 kg');
        expect(root.querySelector('[data-measure="waist"]')?.textContent).toContain('Change +1 cm');
        expect(root.querySelector('[data-measure="weight"] a')?.getAttribute('href')).toBe('/weight-history');
        expect(root.querySelector('[data-measure="waist"] a')?.getAttribute('href')).toBe('/waist-history');
    });
    it('converts the last measurement and the change when the user switches units', () => {
        const start = { weight: 75, waist: 82 };
        const end = { weight: 76, waist: 81 };
        const { root, fixture } = setup({ weight: [start.weight, end.weight], waist: [start.waist, end.waist], water: [null, null] });
        TestBed.inject(MeasurementSystemService).setSystem('imperial');
        fixture.detectChanges();
        expect(root.querySelector('[data-measure="weight"]')?.textContent).toContain('167.6 lb');
        expect(root.querySelector('[data-measure="weight"]')?.textContent).toContain('Change +2.2 lb');
        expect(root.querySelector('[data-measure="waist"]')?.textContent).toContain('31.9 in');
        expect(root.querySelector('[data-measure="waist"]')?.textContent).toContain('Change −0.4 in');
    });
    it('does not extend a single reading across the whole period or invent a change', () => {
        const weight = 70;
        const { root } = setup({ weight: [null, weight, null], waist: [null, null, null], water: [] });
        expect(root.querySelectorAll('svg[viewBox="0 0 100 40"]')).toHaveLength(1);
        expect(root.querySelector('[data-measure="weight"] path')?.getAttribute('d')).toBe('M50.00 20.00');
        expect(root.textContent).toContain('STATISTICS.PANELS.SINGLE');
        expect(root.textContent).toContain('STATISTICS.PANELS.NO_MEASURES');
        expect(root.textContent).toContain('STATISTICS.PANELS.NO_WATER');
        expect(root.textContent).not.toContain('Change');
    });
    it('keeps three placeholders with no links while loading', () => {
        const { root } = setup({ weight: [], waist: [], water: [] }, true);
        expect(root.querySelectorAll('fd-skeleton')).toHaveLength(PLACEHOLDER_COUNT);
        expect(root.querySelectorAll('a')).toHaveLength(0);
    });
});

it('centers a single day water reading on the graph', () => {
    const volume = 350;
    const { root } = setup({ weight: [], waist: [], water: [volume] });
    expect(root.querySelector('[data-measure="water"] path')?.getAttribute('d')).toBe('M50.00 20.00');
    expect(root.textContent).toContain('350 ml');
});
