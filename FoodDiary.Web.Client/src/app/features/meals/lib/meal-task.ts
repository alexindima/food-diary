import { normalizeMealType } from '../../../shared/lib/meal-type.util';
import type { ClientTask } from '../../../shared/models/dietologist.data';
import type { Meal } from '../../../shared/models/meal.data';
import { profileInputFields } from '../../../shared/platform/profile-instant';

// Ingredient photos, fallback illustrations and recognition input do not count as a diary photo.
export function hasMealPhoto(meal: Meal): boolean {
    return (meal.imageUrl?.trim().length ?? 0) > 0 || (meal.imageAssetId?.length ?? 0) > 0;
}

export function taskMatchesMealDayAndType(task: ClientTask, meal: Meal, zone: string): boolean {
    const type = normalizeMealType(task.mealType);
    const instant = new Date(meal.date);
    return (
        type !== null &&
        type === normalizeMealType(meal.mealType) &&
        Number.isFinite(instant.getTime()) &&
        task.mealDate === profileInputFields(instant, zone).date
    );
}

export function canLinkMealTask(task: ClientTask, meal: Meal, zone: string): boolean {
    return (
        task.canChangeStatus === true &&
        task.status === 'Open' &&
        taskMatchesMealDayAndType(task, meal, zone) &&
        (task.requiresPhoto !== true || hasMealPhoto(meal))
    );
}
