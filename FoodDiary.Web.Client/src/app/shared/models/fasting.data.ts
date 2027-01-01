import type { PageOf } from './page-of.data';
import type { CalendarDate, UtcInstant } from './semantics/date-value';
import type { FastingSessionId } from './semantics/entity-id';

export type FastingProtocol = 'Fast16Eat8' | 'Fast18Eat6' | 'Fast20Eat4' | 'Fast24' | 'Fast36' | 'Fast72' | 'Custom' | 'CustomIntermittent';
export type FastingSessionStatus = 'Active' | 'Completed' | 'Interrupted' | 'Skipped' | 'Postponed';
export type FastingPlanType = 'Intermittent' | 'Extended' | 'Cyclic';
export type FastingOccurrenceKind = 'FastingWindow' | 'EatingWindow' | 'FastDay' | 'EatDay';
export type FastingMode = 'intermittent' | 'extended' | 'cyclic';
export type FastingMessageTone = 'warning' | 'positive' | 'neutral';

export type FastingProtocolOption = {
    value: FastingProtocol;
    labelKey: string;
    hours: number;
    category: 'intermittent' | 'extended';
};

export type FastingSession = {
    id: FastingSessionId;
    startedAtUtc: UtcInstant;
    endedAtUtc: UtcInstant | null;
    initialPlannedDurationHours: number;
    addedDurationHours: number;
    durationRevision: number;
    plannedDurationHours: number;
    protocol: string;
    planType: FastingPlanType;
    occurrenceKind: FastingOccurrenceKind;
    cyclicFastDays: number | null;
    cyclicEatDays: number | null;
    cyclicEatDayFastHours: number | null;
    cyclicEatDayEatingWindowHours: number | null;
    cyclicPhaseDayNumber: number | null;
    cyclicPhaseDayTotal: number | null;
    isCompleted: boolean;
    status: FastingSessionStatus;
    notes: string | null;
    checkInAtUtc: UtcInstant | null;
    hungerLevel: number | null;
    energyLevel: number | null;
    moodLevel: number | null;
    symptoms: string[];
    checkInNotes: string | null;
    checkIns: FastingCheckIn[];
};

export type FastingCheckIn = {
    id: string;
    checkedInAtUtc: string;
    hungerLevel: number;
    energyLevel: number;
    moodLevel: number;
    symptoms: string[];
    notes: string | null;
};

export type FastingStats = {
    totalCompleted: number;
    currentStreak: number;
    averageDurationHours: number;
    endedFastCountLast30Days?: number;
    completionRateLast30Days: number;
    checkInRateLast30Days: number;
    lastCheckInAtUtc: string | null;
    topSymptom: string | null;
};

export type FastingMessage = {
    id: string;
    titleKey: string;
    bodyKey: string;
    tone: FastingMessageTone;
    bodyParams: Record<string, string> | null;
};

export type FastingInsights = {
    alerts: FastingMessage[];
    insights: FastingMessage[];
};

export type FastingWeekDay = {
    date: CalendarDate;
    durationHours: number;
    sessionCount: number;
    completedCount: number;
    withCheckInCount: number;
};

export type FastingOverview = {
    week?: FastingWeekDay[];
    currentSession: FastingSession | null;
    stats: FastingStats;
    insights: FastingInsights;
    history: PageOf<FastingSession>;
};

export type StartFastingPayload = {
    protocol?: string;
    planType?: FastingPlanType;
    plannedDurationHours?: number;
    cyclicFastDays?: number;
    cyclicEatDays?: number;
    cyclicEatDayFastHours?: number;
    cyclicEatDayEatingWindowHours?: number;
    notes?: string;
};

export type ExtendFastingPayload = {
    additionalHours: number;
};

export type ReduceFastingTargetPayload = {
    reducedHours: number;
};

export type UpdateFastingCheckInPayload = {
    hungerLevel: number;
    energyLevel: number;
    moodLevel: number;
    symptoms?: string[] | null;
    checkInNotes?: string | null;
};

export type FastingHistoryQuery = {
    sessionId?: FastingSessionId;
    from?: string;
    to?: string;
    page?: number;
    limit?: number;
};

export const FASTING_PROTOCOL_CATALOG: { readonly [Protocol in FastingProtocol]: FastingProtocolOption & { value: Protocol } } = {
    Fast16Eat8: { value: 'Fast16Eat8', labelKey: 'FASTING.PROTOCOL_16_8', hours: 16, category: 'intermittent' },
    Fast18Eat6: { value: 'Fast18Eat6', labelKey: 'FASTING.PROTOCOL_18_6', hours: 18, category: 'intermittent' },
    Fast20Eat4: { value: 'Fast20Eat4', labelKey: 'FASTING.PROTOCOL_20_4', hours: 20, category: 'intermittent' },
    CustomIntermittent: {
        value: 'CustomIntermittent',
        labelKey: 'FASTING.PROTOCOL_CUSTOM_INTERMITTENT',
        hours: 16,
        category: 'intermittent',
    },
    Fast24: { value: 'Fast24', labelKey: 'FASTING.PROTOCOL_24_0', hours: 24, category: 'extended' },
    Fast36: { value: 'Fast36', labelKey: 'FASTING.PROTOCOL_36_0', hours: 36, category: 'extended' },
    Fast72: { value: 'Fast72', labelKey: 'FASTING.PROTOCOL_72_0', hours: 72, category: 'extended' },
    Custom: { value: 'Custom', labelKey: 'FASTING.PROTOCOL_CUSTOM', hours: 16, category: 'extended' },
};

export const FASTING_PROTOCOLS: FastingProtocolOption[] = Object.values(FASTING_PROTOCOL_CATALOG);

export type CyclicPresetOption = {
    fastDays: number;
    eatDays: number;
    label: string;
};

export type CyclicPresetSelection = 'custom' | `${number}:${number}`;

export const CYCLIC_PRESETS: CyclicPresetOption[] = [
    { fastDays: 1, eatDays: 1, label: '1:1' },
    { fastDays: 1, eatDays: 2, label: '1:2' },
    { fastDays: 1, eatDays: 3, label: '1:3' },
    { fastDays: 2, eatDays: 1, label: '2:1' },
    { fastDays: 3, eatDays: 1, label: '3:1' },
];

export const FASTING_SYMPTOM_OPTIONS = [
    { value: 'headache', labelKey: 'FASTING.CHECK_IN.SYMPTOMS.HEADACHE', descriptionKey: 'FASTING.CHECK_IN.SYMPTOM_HINTS.HEADACHE' },
    { value: 'weakness', labelKey: 'FASTING.CHECK_IN.SYMPTOMS.WEAKNESS', descriptionKey: 'FASTING.CHECK_IN.SYMPTOM_HINTS.WEAKNESS' },
    { value: 'cravings', labelKey: 'FASTING.CHECK_IN.SYMPTOMS.CRAVINGS', descriptionKey: 'FASTING.CHECK_IN.SYMPTOM_HINTS.CRAVINGS' },
    {
        value: 'irritability',
        labelKey: 'FASTING.CHECK_IN.SYMPTOMS.IRRITABILITY',
        descriptionKey: 'FASTING.CHECK_IN.SYMPTOM_HINTS.IRRITABILITY',
    },
    { value: 'dizziness', labelKey: 'FASTING.CHECK_IN.SYMPTOMS.DIZZINESS', descriptionKey: 'FASTING.CHECK_IN.SYMPTOM_HINTS.DIZZINESS' },
    { value: 'good', labelKey: 'FASTING.CHECK_IN.SYMPTOMS.GOOD', descriptionKey: 'FASTING.CHECK_IN.SYMPTOM_HINTS.GOOD' },
] as const;
