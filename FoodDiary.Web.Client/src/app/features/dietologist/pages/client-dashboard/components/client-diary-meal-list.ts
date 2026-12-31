import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { createImageFailureState, FdUiButtonComponent, FdUiCardComponent, FdUiFormErrorComponent, FdUiIconComponent } from 'fd-ui-kit';

import { ViewportService } from '../../../../../shared/platform/viewport.service';
import type { DiaryMeal } from '../client-dashboard-lib/client-diary-meals';
import { ClientDiaryMealDetailComponent } from './client-diary-meal-detail';

@Component({
    selector: 'fd-client-diary-meal-list',
    imports: [
        ClientDiaryMealDetailComponent,
        FdUiCardComponent,
        FdUiIconComponent,
        FdUiButtonComponent,
        FdUiFormErrorComponent,
        TranslatePipe,
    ],
    templateUrl: './client-diary-meal-list.html',
    styleUrl: './client-diary-meal-list.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientDiaryMealListComponent {
    protected readonly mobile = inject(ViewportService).isMobile;
    public readonly meals = input.required<readonly DiaryMeal[]>();
    public readonly selectedMealId = input<string | null>(null);
    public readonly dayLabel = input.required<string>();
    public readonly count = input.required<string>();
    public readonly calories = input<string | null>(null);
    public readonly target = input<string | null>(null);
    public readonly returnLabel = input<string | null>(null);
    public readonly canRecommend = input(true);
    public readonly hasMore = input(false);
    public readonly loadingMore = input(false);
    public readonly moreError = input(false);
    public readonly mealSelected = output<string>();
    public readonly recommend = output<string>();
    public readonly returnRequested = output();
    public readonly loadMore = output();

    private readonly collapsed = linkedSignal({ source: this.selectedMealId, computation: () => false });
    private readonly selected = computed(() => {
        const selected = this.selectedMealId();
        if (selected !== null) {
            return this.meals().find(meal => meal.id === selected);
        }
        return this.mobile() ? undefined : this.meals()[0];
    });
    protected readonly unavailable = computed(() => this.selectedMealId() !== null && this.selected() === undefined && !this.hasMore());
    protected readonly active = computed(() => (this.mobile() && this.collapsed() ? undefined : this.selected()));
    protected readonly desktopMeal = computed(() => (this.mobile() ? undefined : this.active()));
    protected readonly failures = createImageFailureState(() => this.meals().map(meal => meal.photo));
    protected readonly rows = computed(() =>
        this.meals().map(meal => {
            const selected = meal.id === this.active()?.id;
            return {
                ...meal,
                selected,
                expanded: this.mobile() && selected,
                thumbnail: meal.photo !== null && !this.failures.unavailable().has(meal.photo) ? meal.photo : meal.plate,
            };
        }),
    );

    protected select(id: string): void {
        if (this.mobile() && this.active()?.id === id) {
            this.collapsed.set(true);
            return;
        }
        this.collapsed.set(false);
        this.mealSelected.emit(id);
    }
}
