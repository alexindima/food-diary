import type { Badge } from '../models/gamification.data';

export function buildBadgeView(badge: Badge): Badge & { iconName: string; nameKey: string } {
    return {
        ...badge,
        iconName: badge.icon ?? (badge.category === 'streak' ? 'local_fire_department' : 'restaurant'),
        nameKey: `GAMIFICATION.BADGE_${badge.key.toUpperCase()}`,
    };
}
