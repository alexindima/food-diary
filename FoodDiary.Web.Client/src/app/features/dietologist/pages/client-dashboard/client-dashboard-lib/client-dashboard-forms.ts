import { formatDate } from '@angular/common';
import type { FdUiSelectOption } from 'fd-ui-kit/select/fd-ui-select';

import { formatDateInputValue, parseLocalDateInputValue } from '../../../../../shared/lib/local-date.utils';
import type { CreateClientTaskRequest, DietologistRecommendation } from '../../../../../shared/models/dietologist.data';
import type { RecommendationId } from '../../../../../shared/models/semantics/entity-id';

export const RECOMMENDATION_MAX_LENGTH = 2000;
export const TASK_TITLE_MAX_LENGTH = 200;
export const TASK_DETAILS_MAX_LENGTH = 2000;
const LINK_PREVIEW_LENGTH = 84;

export function recommendationLinkOptions(
    recommendations: DietologistRecommendation[],
    locale: string,
    unlinked: string,
): Array<FdUiSelectOption<RecommendationId | null>> {
    const active = recommendations.filter(item => item.canComment === true);
    return [
        { value: null, label: unlinked },
        ...active.map(item => {
            const text = Array.from(item.text.trim().replaceAll(/\s+/gu, ' '));
            const preview = text.length > LINK_PREVIEW_LENGTH ? `${text.slice(0, LINK_PREVIEW_LENGTH).join('')}…` : text.join('');
            return { value: item.id, label: `${formatDate(item.createdAtUtc, 'short', locale)} · ${preview}` };
        }),
    ];
}

export type RecommendationFormModel = {
    text: string;
    templateName: string;
};

export type TaskFormModel = {
    title: string;
    details: string;
    dueDate: string;
};

export function clientTaskRequest(
    value: TaskFormModel,
    recommendationId: RecommendationId | null,
    meal?: { type: string | null; photo: boolean },
): CreateClientTaskRequest {
    const dueDate = parseLocalDateInputValue(value.dueDate);
    return {
        ...(recommendationId === null ? {} : { recommendationId }),
        ...(meal !== undefined && meal.type !== null ? { mealType: meal.type, requiresPhoto: meal.photo } : {}),
        title: value.title.trim(),
        details: value.details.trim() === '' ? null : value.details.trim(),
        ...(dueDate === null ? { dueAtUtc: null } : { dueDate: formatDateInputValue(dueDate) }),
    };
}
