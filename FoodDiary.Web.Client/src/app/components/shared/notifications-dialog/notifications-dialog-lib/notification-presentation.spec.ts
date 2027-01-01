import { describe, expect, it } from 'vitest';

import { decodeNotificationKind } from '../../../../shared/models/notification-kind';
import { notificationPresentation } from './notification-presentation';

describe('notificationPresentation compatibility', () => {
    it.each([
        ['DietologistInvitationReceived', 'medical_information'],
        ['NewRecommendation', 'medical_information'],
        ['NewRecommendationComment', 'medical_information'],
        ['NewRecommendationCommentForDietologist', 'medical_information'],
        ['NewClientTask', 'task_alt'],
        ['ClientTaskChangedForDietologist', 'task_alt'],
        ['ClientTaskCancelled', 'task_alt'],
        ['ClientTaskDueSoon', 'task_alt'],
        ['PasswordSetupSuggested', 'password'],
        ['FastingCheckInReminder', 'timer'],
        ['DietologistInvitationAccepted', 'medical_information'],
        ['NewComment', 'comment'],
    ])('gives %s an identifiable icon', (code, icon) => {
        expect(notificationPresentation(decodeNotificationKind(code)).icon).toBe(icon);
    });
    it.each(['FutureNotification', 'constructor'])('provides a fallback for %s', code => {
        expect(notificationPresentation(decodeNotificationKind(code))).toEqual({ icon: 'notifications', tone: 'blue' });
    });
});
