import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { assert, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { MeasurementChartComponent } from './measurement-chart';
import { measurementWindow } from './weight-trend-card.config';

const POINTS = [
    { label: 'Mar 4', value: 78.5, xPosition: 0.1 },
    { label: 'Mar 7', value: 78, xPosition: 0.2 },
    { label: 'Mar 25', value: 77.5, xPosition: 0.8 },
];
const DATES = ['Mar 1', 'Mar 15', 'Mar 30'];
const MINIMUM = 76;
const MAXIMUM = 80;
const TARGET = 77;
const CHART_WIDTH = 300;
const CHART_HEIGHT = 60;

function setupChart(): {
    fixture: ComponentFixture<MeasurementChartComponent>;
    host: HTMLElement;
    plot: HTMLElement;
    slider: HTMLInputElement;
    tip: HTMLElement;
} {
    TestBed.configureTestingModule({ imports: [MeasurementChartComponent], providers: [provideTranslateTesting()] });
    const fixture = TestBed.createComponent(MeasurementChartComponent);
    fixture.componentRef.setInput('title', 'Weight');
    fixture.componentRef.setInput('points', POINTS);
    fixture.componentRef.setInput('dates', DATES);
    fixture.componentRef.setInput('unit', 'kg');
    fixture.componentRef.setInput('minimum', MINIMUM);
    fixture.componentRef.setInput('maximum', MAXIMUM);
    fixture.componentRef.setInput('target', TARGET);
    fixture.componentRef.setInput('accent', 'var(--fd-color-blue-500)');
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const plot = host.querySelector('.measurement-chart__plot');
    const slider = host.querySelector('input[type=range]');
    const tip = host.querySelector('.measurement-chart__tooltip');
    assert.instanceOf(plot, HTMLElement);
    assert.instanceOf(slider, HTMLInputElement);
    assert.instanceOf(tip, HTMLElement);
    vi.spyOn(plot, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, CHART_WIDTH, CHART_HEIGHT));
    return { fixture, host, plot, slider, tip };
}

describe('MeasurementChartComponent', () => {
    it('aligns dated markers to the full window and only draws in-range targets', () => {
        const { fixture, host } = setupChart();
        expect(Array.from(host.querySelectorAll('.measurement-chart__dates span'), span => span.textContent)).toEqual(DATES);
        expect(Array.from(host.querySelectorAll<HTMLElement>('.fd-ui-line-chart__point'), el => el.style.left)).toEqual([
            '10%',
            '20%',
            '80%',
        ]);
        expect(host.querySelector('[role="img"]')?.getAttribute('aria-label')).toContain('Mar 4 78.5 kg, Mar 7 78 kg, Mar 25 77.5 kg');
        expect(host.querySelector('.fd-ui-line-chart__reference-line--dashed')).toBeInstanceOf(SVGElement);
        fixture.componentRef.setInput('target', MINIMUM - 1);
        fixture.detectChanges();
        expect(host.querySelector('.fd-ui-line-chart__reference-line')).toBeNull();
    });

    it('shows the closest measurement by date on hover and tap, keeping a tap visible until blur', () => {
        const { fixture, plot, tip, slider } = setupChart();
        expect(tip.hidden).toBe(true);
        plot.dispatchEvent(new PointerEvent('pointermove', { clientX: 58, pointerType: 'mouse' }));
        fixture.detectChanges();
        expect(tip.hidden).toBe(false);
        expect(tip.textContent).toContain('Mar 7 · 78 kg');
        plot.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
        fixture.detectChanges();
        expect(tip.hidden).toBe(true);
        plot.dispatchEvent(new PointerEvent('pointerdown', { clientX: 18, pointerType: 'touch' }));
        plot.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'touch' }));
        fixture.detectChanges();
        expect(tip.hidden).toBe(false);
        expect(slider.getAttribute('aria-valuetext')).toBe('Mar 4 · 78.5 kg');
        slider.blur();
        fixture.detectChanges();
        expect(tip.hidden).toBe(true);
    });

    it('exposes the last measurement on focus and updates the readout through the native range', () => {
        const { fixture, slider, tip } = setupChart();
        slider.focus();
        fixture.detectChanges();
        expect(tip.hidden).toBe(false);
        expect(slider.getAttribute('aria-valuetext')).toBe('Mar 25 · 77.5 kg');
        slider.value = '0';
        slider.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        expect(slider.getAttribute('aria-valuetext')).toBe('Mar 4 · 78.5 kg');
        slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        fixture.detectChanges();
        expect(tip.hidden).toBe(true);
        TestBed.inject(TranslateService).use('ru');
        fixture.componentRef.setInput('unit', 'кг');
        fixture.detectChanges();
        expect(slider.getAttribute('aria-valuetext')).toBe('Mar 25 · 77,5 кг');
    });
});

it('uses the epoch for an invalid measurement day', () => {
    expect(measurementWindow('invalid', 'en').end).toBe(0);
});

it('skips gaps and non-finite values and clears the cursor when a series disappears', () => {
    const { fixture, host, slider, plot, tip } = setupChart();
    fixture.componentRef.setInput('points', [
        { label: 'missing', value: null },
        { label: 'invalid', value: Number.NaN },
        { label: 'today', value: TARGET },
    ]);
    fixture.detectChanges();
    expect(slider.getAttribute('aria-valuetext')).toBe('today · 77 kg');
    expect(host.querySelector<HTMLElement>('.measurement-chart__cursor')?.style.getPropertyValue('--x')).toBe('100%');
    vi.spyOn(plot, 'getBoundingClientRect').mockReturnValue(new DOMRect());
    plot.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch' }));
    fixture.detectChanges();
    expect(tip.hidden).toBe(true);
    fixture.componentRef.setInput('points', []);
    fixture.detectChanges();
    expect(slider.hasAttribute('aria-valuetext')).toBe(false);
    expect(host.querySelector('.measurement-chart__cursor')).toBeNull();
});
