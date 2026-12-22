import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { buildDayNutrientShape } from '../day-nutrition-contour.utils';
import type { CalorieReading, ChartLayout, NutrientReading } from './day-summary-chart.utils';

const GOAL_LABEL_SIZE = 12;
let chartIndex = 0;

@Component({
    selector: 'fd-day-summary-contour',
    imports: [TranslatePipe],
    templateUrl: './day-summary-contour.html',
    styleUrl: './day-summary-contour.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DaySummaryContourComponent {
    public readonly calories = input.required<CalorieReading>();
    public readonly bars = input.required<readonly NutrientReading[]>();
    public readonly geometry = input.required<ChartLayout>();
    public readonly selected = input<string | null>(null);
    protected readonly chartId = `day-nutrition-${chartIndex++}`;
    protected readonly hasGoal = computed(() => this.bars().some(bar => bar.target > 0));
    protected readonly shape = computed(() => {
        const { below, unitsPerPixel } = this.geometry();
        return buildDayNutrientShape(this.bars(), below, unitsPerPixel);
    });
    protected readonly labelSize = computed(() => GOAL_LABEL_SIZE * this.geometry().unitsPerPixel);
    protected readonly gradient = computed(() => {
        const bars = this.bars();
        const colors = ['fats', 'fiber', 'carbs', 'protein', 'fats'].map(id => bars.find(bar => bar.id === id)?.colorEnd ?? 'transparent');
        return `conic-gradient(from 45deg, ${colors.join(', ')})`;
    });
}
