import { HttpErrorResponse } from '@angular/common/http';
import { HTTP_STATUS } from 'fd-api/http-status';

import { adminApiErrorCode } from '../../../shared/api/admin-api-error';

export function adminAiPromptFailureKey(error: unknown, run: boolean): string {
    if (error instanceof HttpErrorResponse && error.status === HTTP_STATUS.Forbidden && adminApiErrorCode(error) === 'Ai.ConsentRequired') {
        return 'ADMIN_PROMPTS.CONSENT_REQUIRED';
    }
    if (error instanceof HttpErrorResponse && error.status === HTTP_STATUS.TooManyRequests) {
        return 'ADMIN_PROMPTS.TEST_LIMIT';
    }
    return run ? 'ADMIN_PROMPTS.TEST_ERROR' : 'ADMIN_PROMPTS.PREVIEW_ERROR';
}
