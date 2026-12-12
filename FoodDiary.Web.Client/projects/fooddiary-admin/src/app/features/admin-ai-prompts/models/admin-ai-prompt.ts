import type { AdminId, AdminUtcInstant } from '../../../shared/models/semantics/admin-meaning';
export type AdminAiPrompt = {
    id: AdminId<'ai-prompt'>;
    key: string;
    locale: string;
    promptText: string;
    version: number;
    revision: string;
    isActive: boolean;
    createdOnUtc: AdminUtcInstant;
    updatedOnUtc: AdminUtcInstant | null;
};

export type AdminAiPromptSave = Pick<AdminAiPrompt, 'key' | 'locale' | 'promptText' | 'isActive'> & {
    expectedRevision: string | null;
};
