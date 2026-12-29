import { InjectionToken } from '@angular/core';
import type { Observable } from 'rxjs';

import type { GoalsResponse } from '../../../shared/models/goals.data';

export type NutritionGoalLookup = () => Observable<GoalsResponse | null>;
export const NUTRITION_GOAL_LOOKUP = new InjectionToken<NutritionGoalLookup>('NutritionGoalLookup');
