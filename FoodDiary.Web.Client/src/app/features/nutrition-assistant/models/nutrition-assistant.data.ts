import type { CalendarDate, UtcInstant } from '../../../shared/models/semantics/date-value';
import type { EntityId } from '../../../shared/models/semantics/entity-id';
import type { AssistantAction } from '../actions/assistant-action';

export const MESSAGE_LENGTH = 4000;
export const MEMORY_LENGTH = 240;
export const MEMORY_LIMIT = 20;
export const FEEDBACK_LENGTH = 600;
export const EXPERIMENT_LENGTH = 300;
const WEEK_DAYS = 7;
export const ANALYSIS_DAYS = 28;
export const DIARY_PERIODS = [0, 1, WEEK_DAYS, ANALYSIS_DAYS] as const;
export const INITIATIVES = ['off', 'weekly', 'gentle'] as const;
export type DiaryDays = (typeof DIARY_PERIODS)[number];
export type AssistantReportId = EntityId<'weekly-analysis'>;
export type AssistantMemoryId = EntityId<'assistant-memory'>;

export type AssistantSettings = {
    revision: number;
    accepted: boolean;
    diaryDays: DiaryDays;
    includeGoals: boolean;
    memoryEnabled: boolean;
    initiativeMode: (typeof INITIATIVES)[number];
    language: 'ru' | 'en';
};

export type AssistantMessage = {
    id: EntityId<'assistant-message'>;
    role: 'user' | 'assistant';
    text: string;
    createdAtUtc: UtcInstant;
    diaryDays: DiaryDays;
    suggestedMemory: string | null;
    suggestedExperiment: string | null;
    suggestedReply: string | null;
    action: AssistantAction | null;
};

export type AssistantState = {
    enabled: boolean;
    diaryEnabled: boolean;
    memoryEnabled: boolean;
    initiativesEnabled: boolean;
    actionsEnabled: boolean;
    canChat: boolean;
    revision: number;
    settings: AssistantSettings;
    remaining: number;
    dailyRemaining: number;
    resetsAtUtc: UtcInstant;
    messages: readonly AssistantMessage[];
    memories: ReadonlyArray<{ id: AssistantMemoryId; text: string }>;
    experiment: { text: string; dueDate: CalendarDate; feedback: string | null } | null;
    initiative: string | null;
};

export type AssistantSendRequest = {
    revision: number;
    operationId: string;
    text: string;
    onceDiaryDays: DiaryDays;
    reportId: AssistantReportId | null;
};

export type AssistantChange =
    | { kind: 'deleteMemory'; id: AssistantMemoryId }
    | { kind: 'saveMemory'; id?: AssistantMemoryId; text: string }
    | { kind: 'feedback' | 'startExperiment'; text: string }
    | { kind: 'clearHistory' | 'clearMemory' | 'eraseAll' | 'closeExperiment' | 'dismissInitiative' };
