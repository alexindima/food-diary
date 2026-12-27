import type { AdminAiPromptHttpResponse } from '../../../shared/api/sdk/generated/model/admin-ai-prompt-http-response';
import type { AdminAiPromptScenarioHttpResponse } from '../../../shared/api/sdk/generated/model/admin-ai-prompt-scenario-http-response';
import { requireSdkFields, sdkEnum, sdkOptional } from '../../../shared/api/sdk/sdk-response';
import { adminId, adminUtcInstant, optionalAdminUtcInstant } from '../../../shared/models/semantics/admin-meaning';
import type { AdminAiPrompt } from '../models/admin-ai-prompt';
import type { AdminAiPromptScenario } from '../models/admin-ai-prompt-scenario';

export function adminAiPromptFromSdk(response: AdminAiPromptHttpResponse): AdminAiPrompt {
    const value = requireSdkFields(response, ['id', 'key', 'locale', 'promptText', 'version', 'isActive', 'createdOnUtc', 'revision']);
    if (value.revision.trim() === '') {
        throw new Error('Missing AI prompt revision.');
    }
    return {
        ...value,
        updatedOnUtc: optionalAdminUtcInstant(value.updatedOnUtc ?? null),
        id: adminId<'ai-prompt'>(value.id),
        createdOnUtc: adminUtcInstant(value.createdOnUtc),
    };
}

export function adminAiPromptScenarioFromSdk(response: AdminAiPromptScenarioHttpResponse): AdminAiPromptScenario {
    const value = requireSdkFields(response, [
        'key',
        'locale',
        'promptText',
        'source',
        'sourceLocale',
        'inheritedPromptText',
        'inheritedSource',
        'variables',
        'responseFormatJson',
    ]);
    return {
        ...value,
        key: sdkEnum(value.key, ['vision', 'text-parse', 'nutrition', 'product-label', 'weekly_nutrition_analysis'] as const),
        source: sdkEnum(value.source, ['custom', 'english', 'built-in'] as const),
        inheritedSource: sdkEnum(value.inheritedSource, ['custom', 'english', 'built-in'] as const),
        template: sdkOptional(value.template, adminAiPromptFromSdk),
    };
}
