import { computed, Service, signal } from '@angular/core';

@Service()
export class NutritionDataInvalidationService {
    private readonly lastMealMutation = signal({ version: 0, showProgress: true });
    private readonly dashboardVersionState = signal(0);
    private readonly statisticsVersionState = signal(0);

    public readonly mealsVersion = computed(() => this.lastMealMutation().version);
    public readonly mealProgressVersion = computed(() => (this.lastMealMutation().showProgress ? this.mealsVersion() : null));
    public readonly dashboardVersion = this.dashboardVersionState.asReadonly();
    public readonly statisticsVersion = this.statisticsVersionState.asReadonly();

    public reportMealMutation(feedback: 'progress' | 'custom' = 'progress'): void {
        this.lastMealMutation.update(({ version }) => ({ version: version + 1, showProgress: feedback === 'progress' }));
        this.dashboardVersionState.update(incrementVersion);
        this.statisticsVersionState.update(incrementVersion);
    }

    public reportGoalMutation(): void {
        this.dashboardVersionState.update(incrementVersion);
        this.statisticsVersionState.update(incrementVersion);
    }

    public reportBodyMetricMutation(): void {
        this.dashboardVersionState.update(incrementVersion);
        this.statisticsVersionState.update(incrementVersion);
    }
}

function incrementVersion(version: number): number {
    return version + 1;
}
