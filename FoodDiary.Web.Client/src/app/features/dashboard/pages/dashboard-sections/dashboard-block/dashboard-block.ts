import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, contentChild, inject, input, TemplateRef } from '@angular/core';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { DashboardBlockHostDirective } from '../../dashboard-lib/dashboard-block-host.directive';
import type { DashboardBlockId } from '../../dashboard-lib/dashboard-view.types';
import { DashboardBlockSkeletonComponent } from './dashboard-block-skeleton';

const BLOCK_ICONS: Record<DashboardBlockId, string> = {
    summary: 'track_changes',
    fasting: 'nights_stay',
    hydration: 'water_drop',
    meals: 'restaurant',
    nutrition: 'bar_chart',
    cycle: 'spa',
    weight: 'monitor_weight',
    waist: 'straighten',
    tdee: 'local_fire_department',
    advice: 'lightbulb',
};

@Component({
    selector: 'fd-dashboard-block',
    imports: [FdUiIconComponent, NgTemplateOutlet, DashboardBlockSkeletonComponent],
    templateUrl: './dashboard-block.html',
    styleUrl: './dashboard-block.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '[class.is-compact]': 'state().compact',
        '[class.can-toggle]': 'state().ariaPressed !== null && state().ariaDisabled !== true',
    },
    hostDirectives: [{ directive: DashboardBlockHostDirective, inputs: ['state'], outputs: ['blockActivated'] }],
})
export class DashboardBlockComponent {
    protected readonly state = inject(DashboardBlockHostDirective).state;

    public readonly loadingTemplate = input<TemplateRef<unknown>>();

    protected readonly content = contentChild.required(TemplateRef);
    protected readonly icon = computed(() => BLOCK_ICONS[this.state().blockId]);
}
