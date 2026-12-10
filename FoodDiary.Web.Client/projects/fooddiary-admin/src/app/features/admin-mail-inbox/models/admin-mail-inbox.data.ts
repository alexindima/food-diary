import type { AdminId, AdminUtcInstant } from '../../../shared/models/semantics/admin-meaning';

export type AdminMailInboxUnreadCounts = {
    totalUnread: number;
    commonUnread: number;
    byMailbox: Readonly<Record<string, number>>;
};

export type AdminMailInboxMessageSummary = {
    id: AdminId<'mail-inbox-message'>;
    fromAddress?: string | null;
    envelopeFromAddress?: string | null;
    isTrustedRelay: boolean;
    toRecipients: string[];
    subject?: string | null;
    category: string;
    status: string;
    readAtUtc?: AdminUtcInstant | null;
    receivedAtUtc: AdminUtcInstant;
};

export type AdminMailInboxMessagePage = {
    items: AdminMailInboxMessageSummary[];
    totalItems: number;
    unreadCount?: number | null;
    readCount?: number | null;
};

export type AdminMailInboxMessageDetails = AdminMailInboxMessageSummary & {
    messageId?: string | null;
    textBody?: string | null;
    htmlBody?: string | null;
    rawMime?: string | null;
    contentPurgedAtUtc?: AdminUtcInstant | null;
    dmarcReport?: AdminMailInboxDmarcReport | null;
    replyAddress?: { fromAddress: string; toAddress: string } | null;
};

export type AdminMailReplyDraft = { submissionId: string; textBody: string };

export type AdminMailInboxDmarcReport = {
    isSourceVerified?: boolean;
    organizationName?: string | null;
    reportId?: string | null;
    domain?: string | null;
    dateRangeStartUtc?: AdminUtcInstant | null;
    dateRangeEndUtc?: AdminUtcInstant | null;
    records: AdminMailInboxDmarcRecord[];
};

export type AdminMailInboxDmarcRecord = {
    sourceIp?: string | null;
    count: number;
    disposition?: string | null;
    dkim?: string | null;
    spf?: string | null;
    headerFrom?: string | null;
    envelopeFrom?: string | null;
    dkimDomain?: string | null;
    dkimResult?: string | null;
    spfDomain?: string | null;
    spfResult?: string | null;
};

export type AdminMailInboxFilters = {
    sort?: string | undefined;
    recipient?: string;
    excludeRecipients?: string[];
    category?: string;
    unread?: boolean;
    fromUtc?: string;
    toUtc?: string;
    search?: string;
    fromAddress?: string;
    id?: string;
};
