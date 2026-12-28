import { InjectionToken } from '@angular/core';
import type { Observable } from 'rxjs';

import type { GoalsResponse, UpdateGoalsRequest } from '../../../shared/models/goals.data';

export type ProfileGoalUpdate = Pick<
    UpdateGoalsRequest,
    | 'expectedRevision'
    | 'desiredWeightKg'
    | 'desiredWaistCm'
    | 'dailyCalorieTarget'
    | 'proteinTarget'
    | 'fatTarget'
    | 'carbTarget'
    | 'waterGoal'
>;

export type ProfileGoalActions = {
    updateGoals: (request: ProfileGoalUpdate) => Observable<GoalsResponse | null>;
};

export const PROFILE_GOAL_ACTIONS = new InjectionToken<ProfileGoalActions>('ProfileGoalActions');
