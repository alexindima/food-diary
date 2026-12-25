import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent, FdUiIconComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { PERCENT_MULTIPLIER } from '../../../../../shared/lib/nutrition.constants';
import { type BadgeCollection, unitKey } from '../../../lib/gamification-badge-view';
import { GamificationBadgeCollectionComponent } from './gamification-badge-collection';

@Component({
    selector: 'fd-gamification-habit-path',
    imports: [GamificationBadgeCollectionComponent, TranslatePipe, FdUiCardComponent, FdUiIconComponent],
    templateUrl: './gamification-habit-path.html',
    styleUrl: './gamification-habit-path.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GamificationHabitPathComponent {
    private readonly language = injectCurrentLanguage();
    public readonly currentStreak = input.required<number>();
    public readonly longestStreak = input.required<number>();
    public readonly totalMealsLogged = input.required<number>();
    public readonly collection = input.required<BadgeCollection>();

    private readonly rules = computed(() => new Intl.PluralRules(this.language()));
    protected readonly streakUnit = computed(() => unitKey('DAYS', this.currentStreak(), this.rules()));
    protected readonly bestUnit = computed(() => unitKey('DAYS', this.longestStreak(), this.rules()));
    protected readonly mealUnit = computed(() => unitKey('MEALS', this.totalMealsLogged(), this.rules()));
    protected readonly percentage = computed(() => {
        const next = this.collection().next;
        return next !== null ? (1 - next.remaining / next.threshold) * PERCENT_MULTIPLIER : 0;
    });
    protected readonly stateKey = computed(() => {
        const { earned, total, groups } = this.collection();
        if (total === 0) {
            return 'NO_BADGES';
        }
        if (earned === total) {
            return 'COMPLETE';
        }
        return groups.some(group => group.badges.some(badge => !badge.isEarned && badge.current === null)) ? 'IN_PROGRESS' : 'PENDING';
    });
}
