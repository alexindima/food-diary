import type { ClientTask, DietologistRecommendation, RecommendationComment } from '../../models/dietologist.data';
import { optionalCalendarDate, optionalUtcInstant, utcInstant } from '../../models/semantics/date-value';
import { entityId, type MealId } from '../../models/semantics/entity-id';
import type { ClientTaskHttpResponse } from './generated/model/client-task-http-response';
import type { RecommendationCommentHttpResponse } from './generated/model/recommendation-comment-http-response';
import type { RecommendationHttpResponse } from './generated/model/recommendation-http-response';
import { requireSdkFields, sdkEnum } from './sdk-response';

function linkedMealId(value: string | null | undefined): MealId | null | undefined {
    return value === null || value === undefined ? value : entityId<'meal'>(value);
}

export function clientTaskFromSdk(response: ClientTaskHttpResponse): ClientTask {
    const value = requireSdkFields(response, ['id', 'dietologistUserId', 'clientUserId', 'title', 'status', 'isOverdue', 'createdAtUtc']);
    return {
        ...value,
        recommendationId:
            value.recommendationId === null || value.recommendationId === undefined
                ? value.recommendationId
                : entityId<'recommendation'>(value.recommendationId),
        status: sdkEnum(value.status, ['Open', 'Completed', 'Cancelled'] as const),
        details: value.details ?? null,
        dueDate: optionalCalendarDate(value.dueDate),
        createdDate: optionalCalendarDate(value.createdDate),
        statusChangedDate: optionalCalendarDate(value.statusChangedDate),
        dueAtUtc: optionalUtcInstant(value.dueAtUtc ?? null),
        statusChangedAtUtc: optionalUtcInstant(value.statusChangedAtUtc ?? null),

        linkedMealId: linkedMealId(value.linkedMealId),
        linkedMealDate: optionalCalendarDate(value.linkedMealDate),
        id: entityId<'client-task'>(value.id),
        dietologistUserId: entityId<'user'>(value.dietologistUserId),
        clientUserId: entityId<'user'>(value.clientUserId),
        createdAtUtc: utcInstant(value.createdAtUtc),
    };
}

export function recommendationFromSdk(response: RecommendationHttpResponse): DietologistRecommendation {
    const value = requireSdkFields(response, ['id', 'dietologistUserId', 'text', 'isRead', 'createdAtUtc']);
    return {
        ...value,
        dietologistFirstName: value.dietologistFirstName ?? null,
        dietologistLastName: value.dietologistLastName ?? null,
        linkedMealId: linkedMealId(value.linkedMealId),
        linkedMealDate: optionalCalendarDate(value.linkedMealDate),
        lastClientReplyAtUtc: optionalUtcInstant(value.lastClientReplyAtUtc),
        lastCommentAtUtc: value.lastCommentAtUtc === undefined ? undefined : optionalUtcInstant(value.lastCommentAtUtc),
        lastCommentAuthorUserId:
            value.lastCommentAuthorUserId === null || value.lastCommentAuthorUserId === undefined
                ? value.lastCommentAuthorUserId
                : entityId<'user'>(value.lastCommentAuthorUserId),
        lastCommentId:
            value.lastCommentId === null || value.lastCommentId === undefined
                ? value.lastCommentId
                : entityId<'recommendation-comment'>(value.lastCommentId),
        readAtUtc: optionalUtcInstant(value.readAtUtc ?? null),

        id: entityId<'recommendation'>(value.id),
        dietologistUserId: entityId<'user'>(value.dietologistUserId),
        createdAtUtc: utcInstant(value.createdAtUtc),
    };
}

export function recommendationCommentFromSdk(response: RecommendationCommentHttpResponse): RecommendationComment {
    const value = requireSdkFields(response, ['id', 'recommendationId', 'authorUserId', 'text', 'createdAtUtc']);
    return {
        ...value,
        authorFirstName: value.authorFirstName ?? null,
        authorLastName: value.authorLastName ?? null,
        authorEmail: value.authorEmail ?? null,

        id: entityId<'recommendation-comment'>(value.id),
        recommendationId: entityId<'recommendation'>(value.recommendationId),
        authorUserId: entityId<'user'>(value.authorUserId),
        createdAtUtc: utcInstant(value.createdAtUtc),
    };
}
