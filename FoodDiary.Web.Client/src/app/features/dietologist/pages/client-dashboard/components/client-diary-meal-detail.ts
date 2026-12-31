import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { createImageFailureState, FdUiButtonComponent } from 'fd-ui-kit';

import type { DiaryMeal } from '../client-dashboard-lib/client-diary-meals';

@Component({
    selector: 'fd-client-diary-meal-detail',
    imports: [FdUiButtonComponent, TranslatePipe],
    templateUrl: './client-diary-meal-detail.html',
    styleUrl: './client-diary-meal-detail.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientDiaryMealDetailComponent {
    public readonly meal = input.required<DiaryMeal>();
    public readonly inline = input(false);
    public readonly canRecommend = input(true);
    public readonly returnLabel = input<string | null>(null);
    public readonly recommend = output<string>();
    public readonly returnRequested = output();
    protected readonly failures = createImageFailureState(() => [this.meal().photo]);
    protected readonly photo = computed(() => {
        const url = this.meal().photo;
        return url !== null && !this.failures.unavailable().has(url) ? url : null;
    });
    protected readonly action = computed(() => (this.returnLabel() !== null ? 'arrow_back' : 'chat_bubble_outline'));
    protected activate(): void {
        if (this.returnLabel() !== null) {
            this.returnRequested.emit();
        } else if (this.canRecommend()) {
            this.recommend.emit(this.meal().id);
        }
    }
}
