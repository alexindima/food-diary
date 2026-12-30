import { ChangeDetectionStrategy, Component } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { FdUiPieChartComponent } from './fd-ui-pie-chart';

const CHART_TOTAL = 10;
const SEGMENT_COUNT = 2;

@Component({
    imports: [FdUiPieChartComponent],
    template: `
        <fd-ui-pie-chart title="Total energy" [compact]="true" [showLegend]="false" [segments]="[{ label: 'Protein', value: 40 }]">
            <span>40 kcal</span>
        </fd-ui-pie-chart>
    `,
    changeDetection: ChangeDetectionStrategy.OnPush,
})
class PieChartHostComponent {}

describe('FdUiPieChartComponent', () => {
    let component: FdUiPieChartComponent;
    let fixture: ComponentFixture<FdUiPieChartComponent>;

    const host = (): HTMLElement => fixture.nativeElement as HTMLElement;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [FdUiPieChartComponent],
        }).compileComponents();

        fixture = TestBed.createComponent(FdUiPieChartComponent);
        component = fixture.componentInstance;
    });

    it('should render chart segments and total', () => {
        fixture.componentRef.setInput('title', 'Browsers');
        fixture.componentRef.setInput('segments', [
            { label: 'Opera', value: 8 },
            { label: 'Chrome', value: 2 },
        ]);
        fixture.detectChanges();

        expect(component['total']()).toBe(CHART_TOTAL);
        expect(host().querySelectorAll('.fd-ui-pie-chart__segment')).toHaveLength(SEGMENT_COUNT);
        expect(host().querySelector('.fd-ui-pie-chart__center strong')?.textContent.trim()).toBe('Browsers');
        expect(host().querySelector('.fd-ui-pie-chart__segment title')?.textContent.trim()).toBe('Opera: 8');
        expect(host().querySelector('.fd-ui-pie-chart__legend-item')?.getAttribute('title')).toBe('Opera: 8');
        expect(component['ariaLabel']()).toContain('Browsers: Opera 8, Chrome 2');
    });

    it('should show empty state when there are no positive values', () => {
        fixture.componentRef.setInput('segments', [{ label: 'Desktop', value: 0 }]);
        fixture.detectChanges();

        expect(component['total']()).toBe(0);
        expect(host().querySelectorAll('.fd-ui-pie-chart__segment')).toHaveLength(0);
        expect(host().querySelector('.fd-ui-pie-chart__empty')?.textContent.trim()).toBe('No data');
    });

    it('hides the legend without changing the default layout, total or empty state', () => {
        fixture.componentRef.setInput('segments', [{ label: 'Opera', value: 8 }]);
        fixture.componentRef.setInput('showLegend', false);
        fixture.detectChanges();

        expect(host().querySelector('.fd-ui-pie-chart__legend')).toBeNull();
        expect(host().querySelector('.fd-ui-pie-chart--compact')).toBeNull();
        expect(host().querySelector('.fd-ui-pie-chart__center strong')?.textContent.trim()).toBe('8');
        expect(host().querySelector('.fd-ui-pie-chart__empty')).toBeNull();

        fixture.componentRef.setInput('segments', []);
        fixture.detectChanges();
        expect(host().querySelector('.fd-ui-pie-chart__empty')?.textContent.trim()).toBe('No data');
    });

    it('should render filled pie variant without center label', () => {
        fixture.componentRef.setInput('title', 'Browsers');
        fixture.componentRef.setInput('variant', 'pie');
        fixture.componentRef.setInput('segments', [
            { label: 'Opera', value: 8 },
            { label: 'Chrome', value: 2 },
        ]);
        fixture.detectChanges();

        expect(host().querySelector('.fd-ui-pie-chart')?.classList.contains('fd-ui-pie-chart--pie')).toBe(true);
        expect(host().querySelector('.fd-ui-pie-chart__center')).toBeNull();
        expect(host().querySelector('.fd-ui-pie-chart__segment')?.getAttribute('r')).toBe('7.95775');
        expect(component['ariaLabel']()).toContain('Browsers: Opera 8, Chrome 2');
    });

    it('keeps the title in the empty-state name and gives an unlabeled segment a readable fallback', () => {
        fixture.componentRef.setInput('title', 'Browsers');
        fixture.componentRef.setInput('emptyLabel', 'Unclassified');
        fixture.componentRef.setInput('segments', [{ label: 'Invalid', value: NaN }]);
        fixture.detectChanges();

        const chart = host().querySelector('[role="img"]');
        expect(chart?.getAttribute('aria-label')).toBe('Browsers: Unclassified');
        expect(host().querySelector('.fd-ui-pie-chart__empty')?.textContent.trim()).toBe('Unclassified');
        expect(host().querySelector('.fd-ui-pie-chart__segment')).toBeNull();

        fixture.componentRef.setInput('segments', [
            { label: '  ', value: 1 },
            { label: 'Invalid', value: Infinity },
        ]);
        fixture.detectChanges();
        expect(chart?.getAttribute('aria-label')).toBe('Browsers: Unclassified 1');
        expect(host().querySelector('.fd-ui-pie-chart__legend-label')?.textContent.trim()).toBe('Unclassified');
        expect(host().querySelector('circle.fd-ui-pie-chart__segment title')?.textContent).toBe('Unclassified: 1');
        expect(host().querySelectorAll('circle.fd-ui-pie-chart__segment')).toHaveLength(1);
    });
});

it('keeps the legend independent of compact sizing and announces empty data without a separate row', () => {
    const fixture = TestBed.createComponent(FdUiPieChartComponent);
    fixture.componentRef.setInput('compact', true);
    fixture.componentRef.setInput('segments', [{ label: 'Opera', value: 8 }]);
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    const chart = root.querySelector('.fd-ui-pie-chart--compact');
    expect(chart?.querySelector('.fd-ui-pie-chart__legend-label')?.textContent.trim()).toBe('Opera');

    fixture.componentRef.setInput('segments', []);
    fixture.componentRef.setInput('emptyLabel', 'Empty');
    fixture.detectChanges();
    expect(chart?.querySelector('.fd-ui-pie-chart__empty')).toBeNull();
    expect(chart?.getAttribute('aria-label')).toBe('Empty');
});

it('uses projected content instead of the default center while preserving the accessible title', () => {
    const fixture = TestBed.createComponent(PieChartHostComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.fd-ui-pie-chart__center')?.textContent.trim()).toBe('40 kcal');
    expect(root.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('Total energy: Protein 40');
});

it('cycles the pie chart palette while preserving an explicit segment color', () => {
    const paletteSize = 6;
    const fixture = TestBed.createComponent(FdUiPieChartComponent);
    const segments = Array.from({ length: paletteSize + 1 }, (_, index) => ({ label: String(index), value: 1 }));
    fixture.componentRef.setInput('segments', [...segments, { label: 'Custom', value: 1, color: 'red' }]);
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    const colors = Array.from(root.querySelectorAll<SVGCircleElement>('circle.fd-ui-pie-chart__segment'), segment => segment.style.stroke);
    expect(colors).toHaveLength(segments.length + 1);
    expect(colors[0]).toBe('var(--fd-color-blue-500)');
    expect(colors[paletteSize]).toBe(colors[0]);
    expect(colors.at(-1)).toBe('red');
});
