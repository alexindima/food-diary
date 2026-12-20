import type { UtcInstant } from '../../../shared/models/semantics/date-value';
import type { RefreshTokenSessionId } from '../../../shared/models/semantics/entity-id';

export type ActiveSession = {
    id: RefreshTokenSessionId;
    isCurrent: boolean;
    sessionKind: 'browser' | 'admin' | 'telegram-mini-app' | 'other';
    authProvider: string | null;
    browser: string | null;
    operatingSystem: string | null;
    deviceType: 'Desktop' | 'Mobile' | 'Tablet' | 'Other' | null;
    createdAtUtc: UtcInstant;
    lastActiveAtUtc: UtcInstant;
};

export type SessionRevocation = { kind: 'idle' } | { kind: 'single'; sessionId: RefreshTokenSessionId } | { kind: 'others' };
