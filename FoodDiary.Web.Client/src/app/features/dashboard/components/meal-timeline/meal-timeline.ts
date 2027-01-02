import { ChangeDetectionStrategy, Component, input, linkedSignal, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardSurfaceDirective, FdUiIconComponent } from 'fd-ui-kit';

import { MealSlotControls } from '../../../../components/shared/meals-preview/meal-slot-controls';
import { MealsPreviewEntryComponent } from '../../../../components/shared/meals-preview/meals-preview-entry/meals-preview-entry';
import { UserDateTimePipe } from '../../../../shared/i18n/user-date-time.pipe';
import type { DashboardMealPreviewEntry } from '../../lib/dashboard-nutrition.utils';
import { MealTimelineEntryComponent } from './meal-timeline-entry/meal-timeline-entry';

@Component({
    selector: 'fd-meal-timeline',
    imports: [
        FdUiCardSurfaceDirective,
        UserDateTimePipe,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiIconComponent,
        MealsPreviewEntryComponent,
        MealTimelineEntryComponent,
    ],
    templateUrl: './meal-timeline.html',
    styleUrl: './meal-timeline.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealTimelineComponent extends MealSlotControls {
    public readonly entries = input.required<readonly DashboardMealPreviewEntry[]>();
    public readonly emptyKey = input.required<string>();
    public readonly showDateActions = input.required<boolean>();
    public readonly showEmptyState = input.required<boolean>();
    public readonly favoriteLoadingIds = input<ReadonlySet<string>>(new Set());
    public readonly favoriteToggle = output<{ id: string }>();
    public readonly open = output<{ id: string }>();
    public readonly viewAll = output();

    protected readonly expandedId = linkedSignal<readonly DashboardMealPreviewEntry[], string | null>({
        source: this.entries,
        computation: (entries, previous) => {
            const id = previous?.value ?? null;
            return entries.some(entry => entry.meal?.id === id) ? id : null;
        },
    });

    protected toggleMeal(id: string): void {
        this.expandedId.update(current => (current === id ? null : id));
    }
}
