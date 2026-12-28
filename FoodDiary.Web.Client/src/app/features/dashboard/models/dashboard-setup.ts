import { signal, type WritableSignal } from '@angular/core';

import { measurementDateInputValue } from '../../../shared/lib/measurement-date.utils';
import type { WeightEntrySummary } from '../../../shared/models/dashboard.data';
import type { ActivityLevelOption, User } from '../../../shared/models/user.data';
import type { WeightEntry } from '../../../shared/models/weight-entry.data';

export const GOALS_STEP = 3;
export type SetupStep = 1 | 2 | typeof GOALS_STEP;
export type SetupProfile = {
    birthDate: string | null;
    gender: string | null;
    heightCm: number | null;
    activityLevel: ActivityLevelOption | null;
};

export type SetupValues = SetupProfile & { weightKg: number | null; customCalories: number | null };
export type SetupMode = 'estimate' | 'custom';

// An unfinished draft lives only on this dashboard, never in browser storage.
export class DashboardSetupDraft {
    public readonly step: WritableSignal<SetupStep>;
    public readonly openedAt = new Date();
    public readonly latest: WeightEntrySummary | null;
    public readonly todayEntry: WeightEntry | null;
    public readonly mode = signal<SetupMode>('estimate');
    public readonly skipped = signal(false);
    public readonly values: WritableSignal<SetupValues>;
    public readonly appliedCalories = signal<number | null>(null);
    public savedWeight: WeightEntry | null = null;

    public constructor(
        public readonly user: User,
        public readonly day: string,
        { latest, todayEntry }: { latest: WeightEntrySummary | null; todayEntry: WeightEntry | null },
        step: SetupStep,
    ) {
        this.step = signal(step);
        this.latest = latest;
        this.todayEntry = todayEntry;
        this.values = signal<SetupValues>({
            birthDate: user.birthDate === undefined ? null : measurementDateInputValue(user.birthDate),
            gender: user.gender ?? null,
            heightCm: user.heightCm ?? null,
            activityLevel: user.activityLevel ?? null,
            weightKg: todayEntry?.weightKg ?? latest?.weightKg ?? user.weightKg ?? null,
            customCalories: null,
        });
    }
}
