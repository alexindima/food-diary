import type { UtcInstant } from '../../../shared/models/semantics/date-value';

export type GamificationData = {
    currentStreak: number;
    longestStreak: number;
    totalMealsLogged: number;
    healthScore: number;
    weeklyAdherence: number;
    weeklyGoalProgress?: WeeklyGoalProgress;
    badges: Badge[];
};

export type WeeklyGoalProgress = {
    metDays: number;
    goalDays: number;
};

export type Badge = {
    key: string;
    category: string;
    metric?: string;
    progress?: number;
    threshold: number;
    isEarned: boolean;
    title?: string;
    description?: string;
    icon?: string;
    earnedAtUtc?: UtcInstant | null;
};
