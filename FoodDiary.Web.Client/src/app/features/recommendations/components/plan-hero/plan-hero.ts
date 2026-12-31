import { NgOptimizedImage } from '@angular/common';
import { afterRenderEffect, ChangeDetectionStrategy, Component, computed, type ElementRef, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';

import { doctorName } from '../../lib/recommendation-view';
import { RecommendationsPlanFacade } from '../../lib/recommendations-plan.facade';
import { TaskDeadlineComponent } from '../task-deadline/task-deadline';

@Component({
    selector: 'fd-plan-hero',
    imports: [NgOptimizedImage, RouterLink, TranslatePipe, FdUiButtonComponent, FdUiCardComponent, TaskDeadlineComponent],
    templateUrl: './plan-hero.html',
    styleUrl: './plan-hero.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlanHeroComponent {
    protected readonly plan = inject(RecommendationsPlanFacade);
    protected readonly task = computed(() => {
        const data = this.plan.taskId() !== null ? this.plan.detail : this.plan.nearest;
        return data.hasValue() ? data.value() : null;
    });
    private readonly description = viewChild<ElementRef<HTMLElement>>('description');
    protected readonly clipped = signal(false);
    protected readonly inDiary = computed(() => {
        const task = this.task();
        return task?.status === 'Open' && Boolean(task.mealDate) && Boolean(task.mealType);
    });
    protected readonly doctor = computed(() => {
        const item = this.task();
        return item === null ? '' : doctorName(item);
    });
    protected readonly status = computed(() => {
        const relationship = this.plan.relationship;
        return relationship.hasValue() ? relationship.value()?.status : null;
    });
    protected readonly welcome = computed(() => {
        if (this.status() === 'Accepted') {
            const allDone = this.plan.dates().length > 0 && this.plan.dates().every(task => task.status === 'Completed');
            return {
                heading: allDone ? 'RECOMMENDATIONS.PLAN.ALL_DONE' : 'RECOMMENDATIONS.PLAN.READY',
                body: 'RECOMMENDATIONS.PLAN.READY_TEXT',
            };
        }
        if (this.status() === 'Pending') {
            return { heading: 'RECOMMENDATIONS.PLAN.PENDING', body: 'RECOMMENDATIONS.PLAN.WAIT' };
        }
        return { heading: 'RECOMMENDATIONS.PLAN.CONNECT', body: 'RECOMMENDATIONS.PLAN.CONNECT_TEXT' };
    });
    public constructor() {
        afterRenderEffect({
            read: cleanup => {
                const element = this.description()?.nativeElement;
                if (element === undefined || this.plan.taskId() !== null || (this.task()?.details ?? '') === '') {
                    this.clipped.set(false);
                    return;
                }
                const measure = (): void => {
                    this.clipped.set(element.scrollHeight > element.clientHeight);
                };
                measure();
                if (typeof ResizeObserver !== 'undefined') {
                    const observer = new ResizeObserver(measure);
                    observer.observe(element);
                    cleanup(() => {
                        observer.disconnect();
                    });
                }
            },
        });
    }
}
