import { expect, it } from 'vitest';

import { getAiTrialQuotaErrorKey } from './ai-quota-error.utils';

it('reserves the trial quota explanation for the corresponding AI error', () => {
    expect(getAiTrialQuotaErrorKey({ error: { code: 'Ai.TrialQuotaExceeded' } })).toBe('AI_RECOGNITION.ERROR_TRIAL_QUOTA');
    expect(getAiTrialQuotaErrorKey({ error: { code: 'Ai.RecognitionQueueFull' } })).toBeUndefined();
});
