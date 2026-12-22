import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiIconComponent } from 'fd-ui-kit';

import type { MealCardItem } from '../meal-card/meal-card';
import { MealSlotControls } from './meal-slot-controls';
import { MealsPreviewEntryComponent } from './meals-preview-entry/meals-preview-entry';
import type { MealPreviewEntry } from './meals-preview-lib/meals-preview.types';

@Component({
    selector: 'fd-meals-preview',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiIconComponent, MealsPreviewEntryComponent],
    templateUrl: './meals-preview.html',
    styleUrl: './meals-preview.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealsPreviewComponent extends MealSlotControls {
    public readonly titleKey = input<string>('DASHBOARD.MEALS_TITLE');
    public readonly titleText = input<string | null>(null);
    public readonly viewAllKey = input<string>('DASHBOARD.MEALS_VIEW_ALL');
    public readonly emptyKey = input<string>('DASHBOARD.MEALS_EMPTY');
    public readonly showViewAll = input<boolean>(true);
    public readonly showAddButtons = input<boolean>(true);
    public readonly showAiButtons = input<boolean>(false);
    public readonly showEmptyState = input<boolean>(true);
    public readonly favoriteLoadingIds = input<ReadonlySet<string>>(new Set());
    public readonly favoriteToggle = output<{ id: string }>();
    public readonly entries = input.required<MealPreviewEntry[]>();

    public readonly viewAll = output();
    public readonly open = output<MealCardItem>();
}
