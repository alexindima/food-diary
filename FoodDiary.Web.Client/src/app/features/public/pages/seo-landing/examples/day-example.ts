import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiSegmentedToggleComponent, type FdUiSegmentedToggleOption } from 'fd-ui-kit/segmented-toggle/fd-ui-segmented-toggle';

import { type SampleMeal, sampleServing } from '../../../lib/meal-samples';
import type { DayActions } from './day-actions';
import { DayMealComponent } from './day-meal';

type Entry = { time: string; meal: SampleMeal; alternate: SampleMeal; slot: string };
const morning: Entry = { time: '08:15', meal: 'yogurt', alternate: 'granola', slot: 'SEO_PAGE.BREAKFAST' };
const noon: Entry = { time: '13:00', meal: 'bowl', alternate: 'soup', slot: 'SEO_PAGE.LUNCH' };
const evening: Entry = { time: '19:30', meal: 'salad', alternate: 'bowl', slot: 'SEO_PAGE.DINNER' };
const snack: Entry = { time: '16:15', meal: 'granola', alternate: 'yogurt', slot: 'SEO_PAGE.SNACK' };
type Lunch = 'soup' | 'salad';
const snackTimes = ['11:00', '16:15', '21:00'];

function totals(rows: Entry[]): Pick<ReturnType<typeof sampleServing>, 'calories' | 'protein' | 'fat' | 'carbs'> {
    return rows.reduce(
        (sum, entry) => {
            const food = sampleServing(entry.meal);
            return {
                calories: sum.calories + food.calories,
                protein: sum.protein + food.protein,
                fat: sum.fat + food.fat,
                carbs: sum.carbs + food.carbs,
            };
        },
        { calories: 0, protein: 0, fat: 0, carbs: 0 },
    );
}

function difference(value: number): string {
    return value === 0 ? '' : value > 0 ? `+${value}` : String(value);
}

@Component({
    selector: 'fd-day-example',
    imports: [TranslatePipe, DayMealComponent, FdUiButtonComponent, FdUiSegmentedToggleComponent],
    templateUrl: './day-example.html',
    styleUrl: './day-example.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DayExampleComponent {
    private readonly translate = inject(TranslateService);
    public readonly topic = input.required<string>();
    protected readonly planner = computed(() => this.topic() === 'NUTRITION_PLANNER_PAGE');
    protected readonly tracker = computed(() => this.topic() === 'MEAL_TRACKER_PAGE');
    protected readonly breakdown = computed(() => this.topic() === 'NUTRITION_TRACKER_PAGE');
    protected readonly presentation = computed(() => (this.tracker() ? 'timeline' : this.breakdown() ? 'macros' : 'photo'));
    protected readonly swappable = computed(() => !this.tracker() && !this.planner());
    protected readonly times = snackTimes.map(value => ({ value, label: value }));
    protected readonly lunchOptions = computed<Array<FdUiSegmentedToggleOption<Lunch>>>(() => {
        this.translate.currentLang();
        const label = (key: string, meal: Lunch): string =>
            this.translate.instant('SEO_PAGE.LUNCH_OPTION', {
                name: this.translate.instant(key),
                calories: sampleServing(meal).calories,
            });
        return [
            { value: 'soup', label: label('SEO_PAGE.SOUP_SHORT', 'soup') },
            { value: 'salad', label: label('SEO_PAGE.SALAD_OPTION', 'salad') },
        ];
    });
    protected readonly lunch = linkedSignal({ source: this.topic, computation: (): Lunch => 'soup' });
    public readonly actions = input.required<DayActions>();
    protected readonly withSnack = computed(() => this.actions().withSnack());
    protected readonly snackTime = linkedSignal({ source: this.topic, computation: () => snack.time });
    private readonly baseline = computed<Entry[]>(() => {
        if (this.planner()) {
            return [morning, { ...noon, meal: 'soup' }, { ...evening, meal: 'bowl' }];
        }
        return this.breakdown() ? [morning, noon, snack, evening] : [morning, noon, evening];
    });
    private readonly entries = computed<Entry[]>(() => {
        if (this.planner()) {
            return this.baseline().map(entry => (entry.slot === noon.slot ? { ...entry, meal: this.lunch() } : entry));
        }
        if (this.tracker() && this.withSnack()) {
            return [...this.baseline(), { ...snack, time: this.snackTime() }].sort((a, b) => a.time.localeCompare(b.time));
        }
        const swaps = this.actions().swaps();
        return this.baseline().map(row => (swaps.includes(row.slot) ? { ...row, meal: row.alternate, alternate: row.meal } : row));
    });
    private readonly original = computed(() => totals(this.baseline()));
    private readonly highlight = computed(() => {
        if (this.tracker()) {
            return snack.slot;
        }
        return this.planner() ? noon.slot : this.actions().lastChanged();
    });
    protected readonly rows = computed(() =>
        this.entries().map(entry => ({ ...entry, food: sampleServing(entry.meal), changed: entry.slot === this.highlight() })),
    );
    private readonly total = computed(() => totals(this.entries()));
    protected readonly metrics = computed(() => {
        const previous = this.original();
        const current = this.total();
        const items = [
            {
                label: 'SEO_PAGE.CALORIES',
                value: current.calories,
                difference: difference(current.calories - previous.calories),
                unit: 'SEO_PAGE.KCAL',
            },
            {
                label: 'SEO_PAGE.PROTEIN',
                value: current.protein,
                difference: difference(current.protein - previous.protein),
                unit: 'SEO_PAGE.G',
            },
            { label: 'SEO_PAGE.FAT', value: current.fat, difference: difference(current.fat - previous.fat), unit: 'SEO_PAGE.G' },
            { label: 'SEO_PAGE.CARBS', value: current.carbs, difference: difference(current.carbs - previous.carbs), unit: 'SEO_PAGE.G' },
        ];
        const compactCount = 2;
        return this.tracker() ? items.slice(0, compactCount) : items;
    });
    protected readonly comparison = computed(() => {
        this.translate.currentLang();
        const entry = this.entries().find(item => item.slot === this.actions().lastChanged());
        return entry !== undefined
            ? [entry.alternate, entry.meal].map(meal => this.translate.instant(sampleServing(meal).name)).join(' → ')
            : '';
    });
}
