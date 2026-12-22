import { computed, DestroyRef, DOCUMENT, inject, type Signal, signal } from '@angular/core';

import { requiredAt } from '../../../shared/lib/required-at';
import type { DayNutritionSummaryData, DaySummaryValues } from './day-summary.types';

const TIMING = {
    refresh: 620,
    introduction: 1050,
    seek: 390,
    rewind: 680,
    rewindHold: 1250,
    resume: 480,
    step: 840,
    interval: 1550,
    reducedInterval: 1000,
};
const FADE_OUT_END = 0.4;
const CUBIC_COEFFICIENT = 3;
const KEYS: Array<keyof DaySummaryValues> = ['calories', 'protein', 'carbs', 'fats', 'fiber'];
const ZERO: DaySummaryValues = { calories: 0, protein: 0, fats: 0, carbs: 0, fiber: 0 };

type Frame = { values: DaySummaryValues; position: number; opacity: number };

function timeline(data: DayNutritionSummaryData): DaySummaryValues[] {
    let sum = ZERO;
    const steps = data.meals.map(meal => {
        sum = {
            calories: sum.calories + meal.calories,
            protein: sum.protein + meal.protein,
            fats: sum.fats + meal.fats,
            carbs: sum.carbs + meal.carbs,
            fiber: sum.fiber + meal.fiber,
        };
        return sum;
    });
    // The server's day totals can include more precision than the individual entries.
    const total = (id: keyof DaySummaryValues): number => data.nutrientBars?.find(bar => bar.id === id)?.current ?? sum[id];
    steps[Math.max(0, steps.length - 1)] = {
        calories: data.dailyConsumed,
        protein: total('protein'),
        fats: total('fats'),
        carbs: total('carbs'),
        fiber: total('fiber'),
    };
    return steps;
}

function mix(a: DaySummaryValues, b: DaySummaryValues, t: number): DaySummaryValues {
    return {
        calories: a.calories + (b.calories - a.calories) * t,
        protein: a.protein + (b.protein - a.protein) * t,
        fats: a.fats + (b.fats - a.fats) * t,
        carbs: a.carbs + (b.carbs - a.carbs) * t,
        fiber: a.fiber + (b.fiber - a.fiber) * t,
    };
}

function smooth(t: number): number {
    return t * t * (CUBIC_COEFFICIENT - 2 * t);
}

export class DaySummaryPlayback {
    private readonly view = inject(DOCUMENT).defaultView;
    private readonly destroyRef = inject(DestroyRef);
    private readonly steps: Signal<DaySummaryValues[]>;
    private readonly selection = signal<number | null>(null);
    private readonly animation = signal<Frame | null>(null);
    private timer?: number;
    private request?: number;
    private lastDay?: string;
    private lastTotal?: DaySummaryValues;
    public readonly playing = signal(false);
    public readonly last = computed(() => this.steps().length - 1);
    public readonly index = computed(() => Math.min(this.selection() ?? this.last(), this.last()));
    public readonly atEnd = computed(() => this.index() === this.last());
    public readonly target = computed(() => requiredAt(this.steps(), this.index()));
    public readonly frame = computed<Frame>(() => this.animation() ?? { position: this.index(), values: this.target(), opacity: 1 });

    public constructor(data: Signal<DayNutritionSummaryData>) {
        this.steps = computed(() => timeline(data()));
        this.destroyRef.onDestroy(() => {
            this.stop();
        });
    }

    public reset(dayKey: string): void {
        const previous = this.lastTotal;
        const canAnimate = this.lastDay === dayKey && this.atEnd();
        this.stop();
        this.selection.set(null);
        const next = this.target();
        this.lastDay = dayKey;
        this.lastTotal = next;
        if (canAnimate && previous !== undefined && KEYS.some(key => previous[key] !== next[key])) {
            this.enter(previous, TIMING.refresh);
        }
    }

    public enter(from = ZERO, duration = TIMING.introduction): void {
        const target = this.target();
        const position = this.index();
        this.animate(duration, t => ({ position, values: mix(from, target, t), opacity: t }));
    }

    public stop(): void {
        this.playing.set(false);
        this.view?.clearTimeout(this.timer);
        this.cancelFrame();
    }

    public seek(index: number): void {
        const start = this.frame();
        this.stop();
        this.move(start, index, TIMING.seek);
    }

    public toggle(): void {
        if (this.playing()) {
            this.view?.clearTimeout(this.timer);
            this.playing.set(false);
            return;
        }
        if (this.last() === 0) {
            return;
        }
        this.playing.set(true);
        if (this.atEnd()) {
            const start = this.frame();
            this.selection.set(0);
            const target = this.target();
            // Cross-fade the trace instead of dragging the cursor backwards through every meal.
            this.animate(TIMING.rewind, t => ({
                position: t < FADE_OUT_END ? start.position : 0,
                opacity: t < FADE_OUT_END ? start.opacity * (1 - t / FADE_OUT_END) : (t - FADE_OUT_END) / (1 - FADE_OUT_END),
                values: mix(start.values, target, t),
            }));
            this.schedule(TIMING.rewindHold);
            return;
        }
        this.schedule(TIMING.resume);
    }

    private schedule(delay: number): void {
        this.timer = this.view?.setTimeout(
            () => {
                this.move(this.frame(), this.index() + 1, TIMING.step);
                if (this.atEnd()) {
                    this.timer = this.view?.setTimeout(
                        () => {
                            this.playing.set(false);
                        },
                        this.reducedMotion() ? 0 : TIMING.step,
                    );
                } else {
                    this.schedule(TIMING.interval);
                }
            },
            this.reducedMotion() ? Math.min(TIMING.reducedInterval, delay) : delay,
        );
    }

    private move(from: Frame, index: number, duration: number): void {
        const end = Math.max(0, Math.min(this.last(), index));
        this.selection.set(end);
        const target = this.target();
        this.animate(duration, t => {
            const position = from.position + (end - from.position) * t;
            const lower = Math.floor(position);
            const upper = Math.ceil(position);
            const values =
                Math.abs(end - from.position) > 1
                    ? mix(requiredAt(this.steps(), lower), requiredAt(this.steps(), upper), smooth(position - lower))
                    : mix(from.values, target, smooth(t));
            return { position, values, opacity: from.opacity + (1 - from.opacity) * t };
        });
    }

    private reducedMotion(): boolean {
        return typeof this.view?.matchMedia === 'function' && this.view.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    private cancelFrame(): void {
        if (this.request !== undefined) {
            this.view?.cancelAnimationFrame(this.request);
            this.request = undefined;
        }
        this.animation.set(null);
    }

    private animate(duration: number, sample: (t: number) => Frame): void {
        this.cancelFrame();
        const view = this.view;
        if (view === null || typeof view.requestAnimationFrame !== 'function' || this.reducedMotion()) {
            return;
        }
        const start = view.performance.now();
        this.animation.set(sample(0));
        const tick = (now: number): void => {
            const t = Math.max(0, (now - start) / duration);
            if (t >= 1) {
                this.animation.set(null);
                this.request = undefined;
                return;
            }
            this.animation.set(sample(smooth(t)));
            this.request = view.requestAnimationFrame(tick);
        };
        this.request = view.requestAnimationFrame(tick);
    }
}
