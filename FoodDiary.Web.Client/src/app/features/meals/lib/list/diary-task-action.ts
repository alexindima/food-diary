import { normalizeMealType } from '../../../../shared/lib/meal-type.util';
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
    | { kind: 'create'; meal?: never; choices?: never }
    | { kind: 'done'; meal: Meal | undefined; choices?: never }
    | { kind: 'link' | 'edit'; meal: Meal; choices?: never }
    | { kind: 'pick'; choices: Meal[]; meal?: never }
);

export function diaryTaskAction(task: ClientTask, entries: readonly Meal[], zone: string, today: boolean): DiaryTaskAction {
    const type = normalizeMealType(task.mealType) ?? 'OTHER';
    if (task.status === 'Completed') {
        const linked = entries.find(meal => meal.id === task.linkedMealId);
        return {
            kind: 'done',
            label: linked !== undefined ? `${PREFIX}OPEN.${type}` : 'RECOMMENDATIONS.PLAN.DETAILS',
            icon: linked !== undefined ? 'restaurant' : 'info_outline',
            meal: linked,
            hint: linked !== undefined ? `${PREFIX}LINKED` : `${PREFIX}COMPLETE`,
            time: '',
        };
    }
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

function createAction(task: ClientTask, type: string, today: boolean, zone: string): DiaryTaskAction {
    const needsPhoto = task.requiresPhoto === true;
    const due = task.dueAtUtc;
    const hint = needsPhoto ? 'NEED_PHOTO' : 'NEED_ENTRY';
    return {
        kind: 'create',
        label: `${PREFIX}ADD.${type}`,
        icon: needsPhoto ? 'photo_camera' : 'add',
        hint: PREFIX + (today && due !== null ? 'DUE' : hint),
        time: due !== null ? profileInputFields(new Date(due), zone).time : '',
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
