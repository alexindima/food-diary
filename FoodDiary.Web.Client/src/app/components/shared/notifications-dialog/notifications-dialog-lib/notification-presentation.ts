import type { KnownNotificationCode, NotificationKind } from '../../../../shared/models/notification-kind';

export type NotificationPresentation = {
    readonly icon: string;
    readonly tone: 'teal' | 'blue' | 'amber' | 'purple';
};

const generic: NotificationPresentation = { icon: 'notifications', tone: 'blue' };
const invitation: NotificationPresentation = { icon: 'medical_information', tone: 'teal' };
const task: NotificationPresentation = { icon: 'task_alt', tone: 'teal' };
const fasting: NotificationPresentation = { icon: 'timer', tone: 'purple' };

const presentations: Readonly<Record<KnownNotificationCode, NotificationPresentation>> = {
    NewRecommendation: invitation,
    NewRecommendationComment: invitation,
    NewRecommendationCommentForDietologist: invitation,
    NewClientTask: task,
    ClientTaskChangedForDietologist: task,
    ClientTaskCancelled: task,
    ClientTaskDueSoon: task,
    PasswordSetupSuggested: { icon: 'password', tone: 'amber' },
    DietologistInvitationReceived: invitation,
    DietologistInvitationAccepted: invitation,
    DietologistInvitationDeclined: invitation,
    NewComment: { icon: 'comment', tone: 'blue' },
    TestNotification: { icon: 'notifications_active', tone: 'blue' },
    FastingCompleted: fasting,
    EatingWindowStarted: fasting,
    FastingWindowStarted: fasting,
    FastingCheckInReminder: fasting,
    WeeklyCheckIn: { icon: 'calendar_today', tone: 'purple' },
    WeeklyNutritionAnalysisReady: { icon: 'auto_awesome', tone: 'purple' },
    WeeklyGoalReminder: { icon: 'flag', tone: 'purple' },
    MealReminder: { icon: 'restaurant', tone: 'amber' },
    WeightReminder: { icon: 'monitor_weight', tone: 'blue' },
    Hydration: { icon: 'water_drop', tone: 'blue' },
    GoalReached: { icon: 'flag', tone: 'teal' },
    Lesson: { icon: 'school', tone: 'blue' },
    MealPlan: { icon: 'restaurant_menu', tone: 'amber' },
    Achievement: { icon: 'emoji_events', tone: 'amber' },
};

export function notificationPresentation(type: NotificationKind): NotificationPresentation {
    return type.kind === 'known' ? presentations[type.code] : generic;
}
