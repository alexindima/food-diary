import { UpperCasePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent, FdUiIconComponent } from 'fd-ui-kit';

import { buildBadgeView } from '../../../lib/gamification-badge-view';
import type { Badge } from '../../../models/gamification.data';

export type RewardFilter = 'all' | 'habits' | 'nutrition' | 'academy';

@Component({
    selector: 'fd-gamification-badge-collection',
    imports: [TranslatePipe, UpperCasePipe, FdUiCardComponent, FdUiIconComponent],
    templateUrl: './gamification-badge-collection.html',
    styleUrl: './gamification-badge-collection.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GamificationBadgeCollectionComponent {
    public readonly badges = input.required<readonly Badge[]>();
    public readonly earnedCount = input.required<number>();
    protected readonly activeFilter = signal<RewardFilter>('all');
    protected readonly filters: RewardFilter[] = ['all', 'habits', 'nutrition', 'academy'];
    protected readonly filteredBadges = computed(() => {
        const activeFilter = this.activeFilter();
        return this.badges()
            .filter(badge => activeFilter === 'all' || this.badgeFilter(badge) === activeFilter)
            .map(buildBadgeView);
    });
    protected setFilter(filter: RewardFilter): void {
        this.activeFilter.set(filter);
    }

    protected badgeFilter(badge: Badge): RewardFilter {
        if (badge.category === 'streak') {
            return 'habits';
        }

        return badge.category === 'academy' ? 'academy' : 'nutrition';
    }
}
