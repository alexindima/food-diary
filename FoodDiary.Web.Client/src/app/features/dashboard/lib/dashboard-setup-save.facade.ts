import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { firstValueFrom } from 'rxjs';

import { UserService } from '../../../shared/api/user.service';
import { measurementDateInputValue, toMeasurementDateIso } from '../../../shared/lib/measurement-date.utils';
import { UpdateUserDto } from '../../../shared/models/user.data';
import { NutritionDataInvalidationService } from '../../../shared/state/nutrition-data-invalidation.service';
import { PROFILE_GOAL_ACTIONS } from '../../goals/contracts/profile-goal-actions';
import { WEIGHT_MEASUREMENT_ACTIONS } from '../../weight-history/contracts/weight-measurement-actions';
import type { DashboardSetupDraft } from '../models/dashboard-setup';
import { classicMacros } from './dashboard-setup-calculation';

@Injectable()
export class DashboardSetupSaveFacade {
    private readonly users = inject(UserService);
    private readonly goals = inject(PROFILE_GOAL_ACTIONS);
    private readonly weights = inject(WEIGHT_MEASUREMENT_ACTIONS);
    private readonly invalidation = inject(NutritionDataInvalidationService);
    private readonly toast = inject(FdUiToastService);
    private readonly translate = inject(TranslateService);
    private readonly destroyRef = inject(DestroyRef);
    public readonly busy = signal(false);

    public async applyAsync(draft: DashboardSetupDraft, calories: number): Promise<boolean> {
        if (this.busy() || !this.active(draft)) {
            return false;
        }
        this.busy.set(true);
        let errorKey = 'DASHBOARD.GUIDE.GOALS_ERROR';
        try {
            // The first measurement can advance the goals revision. Apply the reviewed targets first.
            if (draft.appliedCalories() === null) {
                await this.updateGoalsAsync(draft, calories);
            }
            if (!this.active(draft) || draft.appliedCalories() !== calories) {
                return false;
            }
            errorKey = 'DASHBOARD.GUIDE.WEIGHT_ERROR';
            if (!draft.skipped()) {
                await this.saveWeightAsync(draft);
            }
            errorKey = 'DASHBOARD.GUIDE.PROFILE_ERROR';
            return await this.finishAsync(draft);
        } catch {
            if (this.active(draft)) {
                this.toast.error(this.translate.instant(errorKey));
            }
            return false;
        } finally {
            this.onSettled(draft);
        }
    }

    private onSettled(draft: DashboardSetupDraft): void {
        this.busy.set(false);
        if (draft.appliedCalories() !== null && this.active(draft)) {
            this.invalidation.reportGoalMutation();
        }
    }

    private async finishAsync(draft: DashboardSetupDraft): Promise<boolean> {
        const current = this.users.user();
        if (current === null || !this.active(draft)) {
            return false;
        }
        const update = draft.skipped() ? new UpdateUserDto({}) : profileChanges(draft);
        update.dashboardLayout = { ...current.dashboardLayout, setupHintDismissed: true };
        const saved = await firstValueFrom(this.users.update(update).pipe(takeUntilDestroyed(this.destroyRef)));
        if (!this.active(draft)) {
            return false;
        }
        if (saved?.dashboardLayout?.setupHintDismissed !== true) {
            throw new Error('Setup was not confirmed');
        }
        this.toast.success(this.translate.instant('DASHBOARD.GUIDE.SAVED'));
        return true;
    }

    private active(draft: DashboardSetupDraft): boolean {
        return !this.destroyRef.destroyed && this.users.user()?.id === draft.user.id;
    }

    private async updateGoalsAsync(draft: DashboardSetupDraft, calories: number): Promise<void> {
        const macros = classicMacros(calories);
        const goals = await firstValueFrom(
            this.goals
                .updateGoals({
                    expectedRevision: draft.user.goalsRevision,
                    dailyCalorieTarget: calories,
                    proteinTarget: macros.proteins,
                    fatTarget: macros.fats,
                    carbTarget: macros.carbs,
                })
                .pipe(takeUntilDestroyed(this.destroyRef)),
        );
        if (goals === null) {
            throw new Error('Goals were not confirmed');
        }
        draft.appliedCalories.set(calories);
    }

    private async saveWeightAsync(draft: DashboardSetupDraft): Promise<void> {
        const weightKg = draft.values().weightKg;
        const original = draft.todayEntry;
        if (draft.savedWeight !== null || weightKg === (original ?? draft.latest)?.weightKg) {
            return;
        }
        const date = toMeasurementDateIso(draft.day);
        if (date === null || weightKg === null) {
            throw new RangeError('Invalid measurement');
        }
        draft.savedWeight = await firstValueFrom(this.weights.save({ date, weightKg }, original).pipe(takeUntilDestroyed(this.destroyRef)));
    }
}

function profileChanges(draft: DashboardSetupDraft): UpdateUserDto {
    const { user } = draft;
    const { birthDate, gender, heightCm, activityLevel } = draft.values();
    return new UpdateUserDto({
        birthDate: user.birthDate !== undefined && measurementDateInputValue(user.birthDate) === birthDate ? undefined : birthDate,
        gender: user.gender === gender ? undefined : gender,
        heightCm: user.heightCm === heightCm ? undefined : heightCm,
        activityLevel: user.activityLevel === activityLevel ? undefined : activityLevel,
    });
}
