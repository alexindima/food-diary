import type { UtcInstant } from '../../../shared/models/semantics/date-value';

export type GamificationData = {
    currentStreak: number;
    longestStreak: number;
    totalMealsLogged: number;
    healthScore: number;
    weeklyAdherence: number;
    badges: Badge[];
};

export type Badge = {
    key: string;
    category: string;
    threshold: number;
    isEarned: boolean;
    title?: string;
    description?: string;
    icon?: string;
    earnedAtUtc?: UtcInstant | null;
};
