import { computed, inject, Service } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';

import { injectCurrentLanguage } from '../../../shared/i18n/inject-current-language';
import { GamificationService } from '../api/gamification.service';

@Service()
export class GamificationFacade {
    private readonly gamificationService = inject(GamificationService);
    private readonly dataResource = rxResource({
        // Badge titles and descriptions are localized by the API.
        params: injectCurrentLanguage(),
        stream: () => this.gamificationService.getData(),
    });

    public readonly isLoading = this.dataResource.isLoading;
    public readonly hasError = computed(() => this.dataResource.error() !== undefined);
    public readonly hasProgress = computed(() => this.dataResource.hasValue());
    public readonly data = computed(() => (this.dataResource.hasValue() ? this.dataResource.value() : null));

    public readonly currentStreak = computed(() => this.data()?.currentStreak ?? 0);
    public readonly longestStreak = computed(() => this.data()?.longestStreak ?? 0);
    public readonly totalMealsLogged = computed(() => this.data()?.totalMealsLogged ?? 0);
    public readonly healthScore = computed(() => this.data()?.healthScore ?? 0);
    public readonly weeklyGoalProgress = computed(() => this.data()?.weeklyGoalProgress ?? null);
    public readonly badges = computed(() => this.data()?.badges ?? []);

    public initialize(): void {
        this.dataResource.reload();
    }
}
