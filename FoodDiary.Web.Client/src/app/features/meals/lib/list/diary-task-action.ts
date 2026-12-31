import { type MealTypeOption, normalizeMealType } from '../../../../shared/lib/meal-type.util';
import type { ClientTask } from '../../../../shared/models/dietologist.data';
import type { Meal } from '../../../../shared/models/meal.data';
import { profileInputFields } from '../../../../shared/platform/profile-instant';
import { hasMealPhoto, taskMatchesMealDayAndType } from '../meal-task';

const PREFIX = 'MEAL_LIST.DIARY_TASKS.';

type DiaryTaskAction = {
    label: string;
    icon: string;
    hint: string;
    time: string;
} & (
    | { kind: 'create'; type: MealTypeOption; meal?: never; choices?: never }
    | { kind: 'done'; meal: Meal | undefined; choices?: never }
    | { kind: 'link' | 'edit'; meal: Meal; choices?: never }
    | { kind: 'pick'; choices: Meal[]; meal?: never }
);

export function diaryTaskAction(task: ClientTask, entries: readonly Meal[], zone: string, today: boolean): DiaryTaskAction {
    if (task.status === 'Completed') {
        return completedAction(task, entries);
    }
    const type = normalizeMealType(task.mealType) ?? 'OTHER';
    const choices = entries.filter(meal => taskMatchesMealDayAndType(task, meal, zone));
    const meal = choices[0];
    if (meal === undefined) {
        return createAction(task, type, today, zone);
    }
    if (choices.length > 1) {
        return { kind: 'pick', label: `${PREFIX}CHOOSE`, icon: 'list', hint: `${PREFIX}MULTIPLE`, time: '', choices };
    }
    return existingAction(task, meal, type, zone);
}

function completedAction(task: ClientTask, entries: readonly Meal[]): DiaryTaskAction {
    const hasLink = task.linkedMealId !== undefined && task.linkedMealId !== null;
    const linked = entries.find(meal => meal.id === task.linkedMealId);
    const linkedType = normalizeMealType(linked?.mealType) ?? 'OTHER';
    return {
        kind: 'done',
        label: hasLink ? `${PREFIX}OPEN.${linkedType}` : 'RECOMMENDATIONS.PLAN.DETAILS',
        icon: hasLink ? 'restaurant' : 'info_outline',
        meal: linked,
        hint: hasLink ? `${PREFIX}LINKED` : `${PREFIX}COMPLETE`,
        time: '',
    };
}

function createAction(task: ClientTask, type: MealTypeOption, today: boolean, zone: string): DiaryTaskAction {
    const needsPhoto = task.requiresPhoto === true;
    const deadline = task.dueAtUtc === null ? null : profileInputFields(new Date(task.dueAtUtc), zone);
    const hint = needsPhoto ? 'NEED_PHOTO' : 'NEED_ENTRY';
    return {
        kind: 'create',
        type,
        label: `${PREFIX}ADD.${type}`,
        icon: needsPhoto ? 'photo_camera' : 'add',
        hint: PREFIX + (today && deadline !== null && deadline.date === task.mealDate ? 'DUE' : hint),
        time: deadline?.time ?? '',
    };
}

function existingAction(task: ClientTask, meal: Meal, type: string, zone: string): DiaryTaskAction {
    if (task.requiresPhoto === true && !hasMealPhoto(meal)) {
        return { kind: 'edit', label: `${PREFIX}PHOTO`, icon: 'photo_camera', hint: `${PREFIX}NO_PHOTO`, time: '', meal };
    }
    return {
        kind: 'link',
        label: `${PREFIX}LINK.${type}`,
        icon: 'link',
        hint: hasMealPhoto(meal) ? `${PREFIX}EXISTING_PHOTO` : `${PREFIX}EXISTING`,
        time: profileInputFields(new Date(meal.date), zone).time,
        meal,
    };
}
