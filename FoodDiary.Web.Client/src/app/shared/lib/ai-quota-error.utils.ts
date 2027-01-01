import { HTTP_STATUS } from 'fd-api/http-status';

import { getNumberProperty, getRecordProperty, getStringProperty } from './unknown-value.utils';

export const AI_TRIAL_QUOTA_EXCEEDED = 'Ai.TrialQuotaExceeded';
export const AI_RECOGNITION_QUEUE_FULL = 'Ai.RecognitionQueueFull';

function aiErrorCode(error: unknown): string | undefined {
    const body = getRecordProperty(error, 'error');
    return typeof error === 'string' ? error : (getStringProperty(body, 'code') ?? getStringProperty(body, 'error'));
}

export function getAiTrialQuotaErrorKey(error: unknown): string | undefined {
    return aiErrorCode(error) === AI_TRIAL_QUOTA_EXCEEDED ? 'AI_RECOGNITION.ERROR_TRIAL_QUOTA' : undefined;
}

export function getAiLimitErrorKey(error: unknown, quotaKey: string): string | undefined {
    const code = aiErrorCode(error);
    if (code === AI_RECOGNITION_QUEUE_FULL) {
        return 'AI_RECOGNITION.ERROR_QUEUE_FULL';
    }
    if (code === AI_TRIAL_QUOTA_EXCEEDED) {
        return 'AI_RECOGNITION.ERROR_TRIAL_QUOTA';
    }
    return code === 'Ai.QuotaExceeded' || getNumberProperty(error, 'status') === HTTP_STATUS.TooManyRequests ? quotaKey : undefined;
}
