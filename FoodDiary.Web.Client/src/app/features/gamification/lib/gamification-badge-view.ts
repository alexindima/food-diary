import type { Badge } from '../models/gamification.data';

const GROUPS = ['meals', 'streak', 'habits', 'academy', 'other'] as const;
type Group = (typeof GROUPS)[number];

const METRICS = {
    TotalMeals: { group: 'meals', icon: 'restaurant', unit: 'MEALS', condition: 'MEALS' },
    LongestStreak: { group: 'streak', icon: 'local_fire_department', unit: 'DAYS', condition: 'STREAK' },
    TotalDiaryDays: { group: 'habits', icon: 'event_available', unit: 'DAYS', condition: 'DIARY' },
    TotalWaterDays: { group: 'habits', icon: 'water_drop', unit: 'DAYS', condition: 'WATER' },
    TotalRecipes: { group: 'habits', icon: 'menu_book', unit: 'RECIPES', condition: 'RECIPES' },
    TotalAcademyArticlesRead: { group: 'academy', icon: 'school', unit: 'ARTICLES', condition: 'ACADEMY' },
    Other: { group: 'other', icon: 'emoji_events', unit: 'OTHER', condition: 'OTHER' },
} as const;
type Metric = keyof typeof METRICS;
const LEGACY_METRICS = new Map<string, Metric>([
    ['meals', 'TotalMeals'],
    ['streak', 'LongestStreak'],
    ['academy', 'TotalAcademyArticlesRead'],
]);

export type BadgeView = Badge & {
    group: Group;
    iconName: string;
    nameKey: string;
    conditionKey: string;
    unitKey: string;
    remainingKey: string;
    statusKey: string;
    current: number | null;
    remaining: number;
};

export type BadgeCollection = {
    groups: Array<{ key: Group; titleKey: string; earned: number; badges: BadgeView[] }>;
    next: BadgeView | null;
    earned: number;
    total: number;
};

function isMetric(value: string): value is Metric {
    return Object.hasOwn(METRICS, value);
}

function resolveMetric(badge: Badge): Metric {
    const metric = badge.metric ?? LEGACY_METRICS.get(badge.category);
    return metric !== undefined && isMetric(metric) ? metric : 'Other';
}

function progressFor(badge: Badge, metric: Metric, streak: number, meals: number): number | null {
    if (badge.isEarned) {
        return badge.threshold;
    }
    // Older responses have no progress for the Academy. Avoid presenting an invented zero.
    const progress = badge.progress ?? (metric === 'TotalMeals' ? meals : metric === 'LongestStreak' ? streak : null);
    return progress === null ? null : Math.min(Math.max(progress, 0), badge.threshold);
}

export function unitKey(unit: string, count: number, rules: Intl.PluralRules): string {
    return `GAMIFICATION.UNITS.${unit}.${rules.select(count).toUpperCase()}`;
}

function buildBadgeView(badge: Badge, streak: number, meals: number, rules: Intl.PluralRules): BadgeView {
    const metric = resolveMetric(badge);
    const { group, icon, condition, unit } = METRICS[metric];
    const current = progressFor(badge, metric, streak, meals);
    const remaining = badge.threshold - (current ?? 0);
    return {
        ...badge,
        group: GROUPS.find(key => key === badge.category) ?? group,
        iconName: badge.icon === undefined || badge.icon.trim() === '' ? icon : badge.icon,
        nameKey: `GAMIFICATION.BADGE_${badge.key.toUpperCase()}`,
        conditionKey: `GAMIFICATION.CONDITIONS.${condition}`,
        unitKey: unitKey(unit, badge.threshold, rules),
        remainingKey: unitKey(unit, remaining, rules),
        statusKey: statusKey(badge, current),
        current,
        remaining,
    };
}

function statusKey(badge: Badge, current: number | null): string {
    if (badge.isEarned) {
        return 'GAMIFICATION.RECEIVED';
    }
    if (current === null) {
        return 'GAMIFICATION.LOCKED';
    }
    return current === badge.threshold ? 'GAMIFICATION.PENDING' : 'GAMIFICATION.PROGRESS';
}

function earnedCount(badges: BadgeView[]): number {
    return badges.filter(badge => badge.isEarned).length;
}

function nextReward(badges: BadgeView[]): BadgeView | null {
    let next: BadgeView | null = null;
    for (const badge of badges) {
        if (badge.isEarned || badge.current === null || badge.remaining <= 0) {
            continue;
        }
        // Compare exact proportions. At zero, start with the smallest meal milestone.
        if (
            next === null ||
            badge.remaining / badge.threshold < next.remaining / next.threshold ||
            (next.current === 0 && badge.group === 'meals' && badge.threshold < next.threshold)
        ) {
            next = badge;
        }
    }
    return next;
}

export function buildBadgeCollection(badges: readonly Badge[], streak: number, meals: number, language: string): BadgeCollection {
    const rules = new Intl.PluralRules(language);
    const views = badges.map(badge => buildBadgeView(badge, streak, meals, rules));
    const groups = GROUPS.map(key => {
        const items = views.filter(badge => badge.group === key);
        return {
            key,
            titleKey: `GAMIFICATION.GROUPS.${key.toUpperCase()}`,
            earned: earnedCount(items),
            badges: items,
        };
    }).filter(group => group.badges.length > 0);
    return { groups, next: nextReward(groups.flatMap(group => group.badges)), earned: earnedCount(views), total: views.length };
}
