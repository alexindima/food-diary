import type { AssistantActionHttpResponse } from '../../../shared/api/sdk/generated/model/assistant-action-http-response';
import type { AssistantMessageHttpResponse } from '../../../shared/api/sdk/generated/model/assistant-message-http-response';
import type { AssistantStateHttpResponse } from '../../../shared/api/sdk/generated/model/assistant-state-http-response';
import { requireSdkFields, sdkEnum, sdkOptional } from '../../../shared/api/sdk/sdk-response';
import { calendarDate, utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import type { AssistantAction } from '../actions/assistant-action';
import { type AssistantMessage, type AssistantState, DIARY_PERIODS, INITIATIVES } from '../models/nutrition-assistant.data';

function actionFromSdk(response: AssistantActionHttpResponse): AssistantAction {
    const value = requireSdkFields(response, ['kind', 'title', 'description', 'servings', 'ingredients', 'steps', 'meals']);
    return {
        kind: value.kind,
        title: value.title,
        description: value.description,
        servings: value.servings,
        steps: value.steps,
        ingredients: value.ingredients.map(item => requireSdkFields(item, ['name', 'amount'])),
        meals: value.meals.map(item => requireSdkFields(item, ['day', 'mealType', 'title', 'servings'])),
    };
}

function messageFromSdk(response: AssistantMessageHttpResponse): AssistantMessage {
    const value = requireSdkFields(response, ['id', 'role', 'text', 'createdAtUtc', 'diaryDays']);
    const hint = value.suggestedReply?.trim();
    return {
        id: entityId<'assistant-message'>(value.id),
        role: sdkEnum(value.role, ['user', 'assistant'] as const),
        text: value.text,
        createdAtUtc: utcInstant(value.createdAtUtc),
        diaryDays: sdkEnum(value.diaryDays, DIARY_PERIODS),
        suggestedMemory: value.suggestedMemory ?? null,
        suggestedExperiment: value.suggestedExperiment ?? null,
        suggestedReply: hint === undefined || hint.length === 0 ? null : hint,
        action: sdkOptional(value.action, actionFromSdk),
    };
}

export function assistantFromSdk(response: AssistantStateHttpResponse): AssistantState {
    const value = requireSdkFields(response, [
        'enabled',
        'diaryEnabled',
        'memoryEnabled',
        'initiativesEnabled',
        'actionsEnabled',
        'canChat',
        'revision',
        'settings',
        'remaining',
        'dailyRemaining',
        'resetsAtUtc',
        'messages',
        'memories',
    ]);
    const settings = requireSdkFields(value.settings, [
        'accepted',
        'diaryDays',
        'includeGoals',
        'memoryEnabled',
        'initiativeMode',
        'language',
    ]);
    return {
        enabled: value.enabled,
        diaryEnabled: value.diaryEnabled,
        memoryEnabled: value.memoryEnabled,
        initiativesEnabled: value.initiativesEnabled,
        actionsEnabled: value.actionsEnabled,
        canChat: value.canChat,
        revision: value.revision,
        settings: {
            revision: value.revision,
            accepted: settings.accepted,
            diaryDays: sdkEnum(settings.diaryDays, DIARY_PERIODS),
            includeGoals: settings.includeGoals,
            memoryEnabled: settings.memoryEnabled,
            initiativeMode: sdkEnum(settings.initiativeMode, INITIATIVES),
            language: sdkEnum(settings.language, ['ru', 'en'] as const),
        },
        remaining: value.remaining,
        dailyRemaining: value.dailyRemaining,
        resetsAtUtc: utcInstant(value.resetsAtUtc),
        messages: value.messages.map(messageFromSdk),
        memories: value.memories.map(item => {
            const fact = requireSdkFields(item, ['id', 'text']);
            return { id: entityId<'assistant-memory'>(fact.id), text: fact.text };
        }),
        experiment: sdkOptional(value.experiment, item => {
            const experiment = requireSdkFields(item, ['text', 'dueDate']);
            return { text: experiment.text, dueDate: calendarDate(experiment.dueDate), feedback: experiment.feedback ?? null };
        }),
        initiative: value.initiative ?? null,
    };
}
