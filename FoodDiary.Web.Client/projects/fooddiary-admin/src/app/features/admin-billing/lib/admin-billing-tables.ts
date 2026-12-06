import { type AdminDataTable, createAdminDataTable } from '../../../shared/table/admin-data-table';
import type { AdminBillingTab } from '../models/admin-billing.models';

export function createAdminBillingTables(onSort: () => void): Record<AdminBillingTab, AdminDataTable> {
    return {
        payments: createAdminDataTable(
            'billing-payments-table',
            'ADMIN_BILLING.TABS.PAYMENTS',
            [
                ['created', 'ADMIN_BILLING.TABLE.DATE', 'desc'],
                ['email', 'ADMIN_COMMON.USER', 'asc'],
                ['provider', 'ADMIN_BILLING.TABLE.PROVIDER', 'asc'],
                ['kind', 'ADMIN_BILLING.TABLE.KIND', 'asc'],
                ['status', 'ADMIN_BILLING.TABLE.STATUS', 'asc'],
                ['amount', 'ADMIN_BILLING.TABLE.AMOUNT', 'desc'],
                ['breakdown', 'ADMIN_BILLING.PAYMENT_BREAKDOWN.TITLE'],
                ['external', 'ADMIN_BILLING.TABLE.EXTERNAL_IDS'],
                ['metadata', 'ADMIN_BILLING.TABLE.METADATA'],
            ],
            onSort,
        ),
        subscriptions: createAdminDataTable(
            'billing-subscriptions-table',
            'ADMIN_BILLING.TABS.SUBSCRIPTIONS',
            [
                ['email', 'ADMIN_COMMON.USER', 'asc'],
                ['provider', 'ADMIN_BILLING.TABLE.PROVIDER', 'asc'],
                ['plan', 'ADMIN_BILLING.TABLE.PLAN', 'asc'],
                ['status', 'ADMIN_BILLING.TABLE.STATUS', 'asc'],
                ['period', 'COMMON.PERIOD', 'desc'],
                ['next-charge', 'ADMIN_BILLING.TABLE.NEXT_CHARGE', 'desc'],
                ['external', 'ADMIN_BILLING.TABLE.EXTERNAL_IDS'],
                ['updated', 'ADMIN_BILLING.TABLE.UPDATED', 'desc'],
            ],
            onSort,
        ),
        'webhook-events': createAdminDataTable(
            'billing-webhooks-table',
            'ADMIN_BILLING.TABS.WEBHOOK_EVENTS',
            [
                ['processed', 'ADMIN_BILLING.TABLE.PROCESSED', 'desc'],
                ['provider', 'ADMIN_BILLING.TABLE.PROVIDER', 'asc'],
                ['event', 'ADMIN_BILLING.TABLE.EVENT', 'asc'],
                ['status', 'ADMIN_BILLING.TABLE.STATUS', 'asc'],
                ['external', 'ADMIN_BILLING.TABLE.EXTERNAL_OBJECT'],
                ['error', 'ADMIN_BILLING.TABLE.ERROR'],
                ['payload', 'ADMIN_BILLING.TABLE.PAYLOAD'],
            ],
            onSort,
        ),
        cancellations: createAdminDataTable(
            'billing-cancellations-table',
            'ADMIN_BILLING.TABS.CANCELLATIONS',
            [
                ['requested', 'ADMIN_BILLING.CANCELLATIONS.REQUESTED', 'desc'],
                ['email', 'ADMIN_BILLING.CANCELLATIONS.USER', 'asc'],
                ['plan', 'ADMIN_BILLING.CANCELLATIONS.PLAN', 'asc'],
                ['outcome', 'ADMIN_BILLING.CANCELLATIONS.OUTCOME', 'asc'],
                ['effective', 'ADMIN_BILLING.CANCELLATIONS.EFFECTIVE', 'desc'],
                ['reason', 'ADMIN_BILLING.CANCELLATIONS.REASON', 'asc'],
                ['comment', 'ADMIN_BILLING.CANCELLATIONS.COMMENT'],
                ['source', 'ADMIN_BILLING.CANCELLATIONS.SOURCE', 'asc'],
            ],
            onSort,
        ),
    };
}
