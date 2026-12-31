import type { AttentionSignal, ClientSummary } from '../../../../../shared/models/dietologist.data';
import type { UserId } from '../../../../../shared/models/semantics/entity-id';
import { buildClientCardViewModels } from './dietologist-clients.mapper';
import type { ClientCardViewModel } from './dietologist-clients.types';

export const rosterFilters = [
    { id: 'all', icon: 'people' },
    { id: 'reply', icon: 'chat_bubble_outline' },
    { id: 'signal', icon: 'notifications_none' },
    { id: 'late', icon: 'schedule' },
] as const;
export const rosterOrders = ['priority', 'name', 'recent'] as const;
export type RosterFilter = (typeof rosterFilters)[number]['id'];
export type RosterOrder = (typeof rosterOrders)[number];
export type RosterRow = ClientCardViewModel & {
    alerts: AttentionSignal[];
    unread: boolean;
    late: boolean;
    priority: number;
    activeAt: ClientSummary['acceptedAtUtc'];
    excerptAt: ClientSummary['acceptedAtUtc'];
    excerpt: string | null;
    canWrite: boolean;
};

function allowed(client: ClientSummary, alert: AttentionSignal): boolean {
    const grants = client.permissions;
    switch (alert.type) {
        case 'DiaryInactivity': {
            return grants.shareMeals;
        }
        case 'CalorieTargetDeviation': {
            return grants.shareStatistics && grants.shareGoals;
        }
        case 'MaterialWeightChange': {
            return grants.shareWeight;
        }
    }
}

const priorityWeights = { reply: 8, overdue: 4, high: 2, alert: 1 };

function rank(unread: boolean, late: boolean, alerts: AttentionSignal[]): number {
    return (
        (unread ? priorityWeights.reply : 0) +
        (late ? priorityWeights.overdue : 0) +
        (alerts.some(s => s.severity === 'High') ? priorityWeights.high : 0) +
        (alerts.length > 0 ? priorityWeights.alert : 0)
    );
}

function newestReply(reply: string | undefined, task: string | undefined): boolean {
    return reply !== undefined && (task === undefined || Date.parse(reply) >= Date.parse(task));
}

function previewTaskTime(client: ClientSummary): ClientSummary['acceptedAtUtc'] | undefined {
    const task = client.taskPreview?.[0];
    return task?.statusChangedAtUtc ?? task?.createdAtUtc;
}

function activity(client: ClientSummary, unread: boolean, late: boolean): Pick<RosterRow, 'activeAt' | 'excerpt' | 'excerptAt'> {
    const taskTime = previewTaskTime(client);
    const replyTime = client.latestReply?.lastClientReplyAtUtc ?? undefined;
    const latestIsReply = newestReply(replyTime, taskTime);
    const activeAt = (latestIsReply ? replyTime : taskTime) ?? client.acceptedAtUtc;
    const showReply = preferReply(unread, latestIsReply, late);
    const excerptAt = (showReply ? replyTime : taskTime) ?? activeAt;
    return { activeAt, excerptAt, excerpt: previewText(client, showReply) };
}

function preferReply(unread: boolean, latestIsReply: boolean, late: boolean): boolean {
    return unread || (latestIsReply && !late);
}

function previewText(client: ClientSummary, showReply: boolean): string | null {
    const text = client.latestReply?.lastClientReplyText;
    const title = client.taskPreview?.[0]?.title;
    return (showReply ? text : title) ?? text ?? title ?? client.email;
}

export function rosterRows(clients: ClientSummary[], alerts: AttentionSignal[], language: string): RosterRow[] {
    const byClient = new Map<UserId, AttentionSignal[]>();
    for (const alert of alerts) {
        const list = byClient.get(alert.clientUserId) ?? [];
        list.push(alert);
        byClient.set(alert.clientUserId, list);
    }
    return buildClientCardViewModels(clients, language).map(item => {
        const client = item.client;
        const signals = (byClient.get(client.userId) ?? []).filter(a => allowed(client, a));
        const reply = client.latestReply;
        const unread = reply?.hasUnreadReplies === true;
        const task = client.taskPreview?.[0];
        const late = client.hasOverdueTasks === true || (task?.status === 'Open' && task.isOverdue);
        const priority = rank(unread, late, signals);
        const canWrite = reply?.canComment === true || Object.values(client.permissions).some(Boolean);
        return { ...item, alerts: signals, unread, late, ...activity(client, unread, late), priority, canWrite };
    });
}
export function matchesFilter(row: RosterRow, filter: RosterFilter): boolean {
    switch (filter) {
        case 'all': {
            return true;
        }
        case 'reply': {
            return row.unread;
        }
        case 'signal': {
            return row.alerts.length > 0;
        }
        case 'late': {
            return row.late;
        }
    }
}
export function visibleRows(
    rows: RosterRow[],
    { filter, search, order }: { filter: RosterFilter; search: string; order: RosterOrder },
    language: string,
): RosterRow[] {
    const words = search.toLocaleLowerCase(language).trim().split(/\s+/u);
    const filtered = rows.filter(row => {
        if (!matchesFilter(row, filter)) {
            return false;
        }
        const text = [row.title, row.client.email].join(' ').toLocaleLowerCase(language);
        return words.every(word => text.includes(word));
    });
    const collator = new Intl.Collator(language, { sensitivity: 'base', numeric: true });
    return filtered.sort((a, b) => {
        if (order === 'priority' && a.priority !== b.priority) {
            return b.priority - a.priority;
        }
        if (order !== 'name') {
            const recent = Date.parse(b.activeAt) - Date.parse(a.activeAt);
            if (recent !== 0) {
                return recent;
            }
        }
        const name = collator.compare(a.title ?? '', b.title ?? '');
        return name === 0 ? a.client.userId.localeCompare(b.client.userId) : name;
    });
}
