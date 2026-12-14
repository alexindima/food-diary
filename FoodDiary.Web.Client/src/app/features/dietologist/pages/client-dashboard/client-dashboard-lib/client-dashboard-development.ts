import type { FieldTree } from '@angular/forms/signals';

import { devDay, devEnum, devRecord, devText } from '../../../../../shared/development/development-input';
import { connectDevelopmentScreen, DevelopmentToolError } from '../../../../../shared/development/development-tools';
import type { ClientSummary } from '../../../../../shared/models/dietologist.data';
import type { DietologistDashboardSnapshot } from '../../../lib/dietologist-dashboard.data';
import {
    RECOMMENDATION_MAX_LENGTH,
    type RecommendationFormModel,
    TASK_DETAILS_MAX_LENGTH,
    TASK_TITLE_MAX_LENGTH,
    type TaskFormModel,
} from './client-dashboard-forms';
import { type DashboardPeriod, parsePeriod } from './client-dashboard-period';

type ClientDashboardScreen = {
    client: () => ClientSummary | null;
    dashboard: () => DietologistDashboardSnapshot | null | undefined;
    loadedMealPage: () => number;
    loading: () => boolean;
    loadingMoreMeals: () => boolean;
    moreMealsError: () => boolean;
    sectionsLoading: () => boolean;
    detailsLoading: () => boolean;
    error: () => string | null;
    selectedDateFrom: () => string;
    selectedDateTo: () => string;
    recommendationForm: FieldTree<RecommendationFormModel>;
    taskForm: FieldTree<TaskFormModel>;
    isSaving: () => boolean;
    canRecommend: () => boolean;
    recommendationDisabledReason: () => string | null;
    applyPeriod: (period: DashboardPeriod<Date>) => void;
};
export function connectClientDashboardScreen(screen: ClientDashboardScreen): void {
    connectDevelopmentScreen({
        kind: 'client-dashboard',
        read: () => readDevelopmentContext(screen),
        isDirty: () => hasDevelopmentDraft(screen),
        draftSchema: {
            type: 'object',
            description:
                'Recommendation: {type:"recommendation",text:string}. Task: {type:"task",title:string,details:string,dueDate:"YYYY-MM-DD"|""}. Never sends.',
            properties: {
                type: { enum: ['recommendation', 'task'] },
                text: { type: 'string', maxLength: RECOMMENDATION_MAX_LENGTH },
                title: { type: 'string', maxLength: TASK_TITLE_MAX_LENGTH },
                details: { type: 'string', maxLength: TASK_DETAILS_MAX_LENGTH },
                dueDate: { type: 'string' },
            },
        },
        fillDraft: draftInput => {
            fillDevelopmentDraft(screen, draftInput);
        },
        clearDraft: () => {
            if (screen.isSaving()) {
                throw new DevelopmentToolError('A save is running.');
            }
            screen.recommendationForm().reset({ text: '', templateName: '' });
            screen.taskForm().reset({ title: '', details: '', dueDate: '' });
        },
        setFilters: filterInput => {
            const filters = devRecord(filterInput, ['dateFrom', 'dateTo', 'timeZone']);
            const dateFrom = devDay(filters['dateFrom']);
            const dateTo = devDay(filters['dateTo']);
            const period = parsePeriod({ dateFrom, dateTo });
            if (period === null || filters['timeZone'] !== new Intl.DateTimeFormat().resolvedOptions().timeZone) {
                throw new DevelopmentToolError('Use the current browser timezone and an ordered calendar range.');
            }
            screen.applyPeriod(period);
        },
    });
}
function fillDevelopmentDraft(screen: ClientDashboardScreen, draftInput: unknown): void {
    if (screen.loading() || screen.sectionsLoading() || screen.client() === null || screen.isSaving()) {
        throw new DevelopmentToolError('Client is not ready.');
    }
    const draft = devRecord(draftInput, ['type', 'text', 'title', 'details', 'dueDate']);
    const type = devEnum(draft['type'], ['recommendation', 'task']);
    if (type === 'recommendation') {
        if (!screen.canRecommend()) {
            throw new DevelopmentToolError('Client permissions do not allow recommendations.');
        }
        screen.recommendationForm().value.set({ text: devText(draft['text'], RECOMMENDATION_MAX_LENGTH, true), templateName: '' });
        screen.recommendationForm().markAsDirty();
    } else {
        const dueDate = draft['dueDate'] === '' ? '' : devDay(draft['dueDate']);
        screen.taskForm().value.set({
            title: devText(draft['title'], TASK_TITLE_MAX_LENGTH, true),
            details: devText(draft['details'], TASK_DETAILS_MAX_LENGTH, true),
            dueDate,
        });
        screen.taskForm().markAsDirty();
    }
}

function hasDevelopmentDraft(screen: ClientDashboardScreen): boolean {
    return (
        screen.recommendationForm().value().text.length > 0 ||
        screen.recommendationForm().value().templateName.length > 0 ||
        screen.taskForm().value().title.length > 0 ||
        screen.taskForm().value().details.length > 0 ||
        screen.taskForm().value().dueDate.length > 0
    );
}

function readDevelopmentContext(screen: ClientDashboardScreen): unknown {
    return {
        clientId: screen.client()?.userId ?? null,
        permissions: screen.client()?.permissions ?? null,
        filterFields: ['dateFrom', 'dateTo', 'timeZone'],
        dateFrom: screen.selectedDateFrom(),
        dateTo: screen.selectedDateTo(),
        loading: screen.loading() || screen.sectionsLoading(),
        error: screen.error(),
        meals: readDevelopmentMeals(screen),
        recommendation: {
            ...screen.recommendationForm().value(),
            valid: screen.recommendationForm().valid(),
            disabledReason: screen.recommendationDisabledReason(),
        },
        task: { ...screen.taskForm().value(), valid: screen.taskForm().valid() },
    };
}

function readDevelopmentMeals(screen: ClientDashboardScreen): unknown {
    const shared = screen.client()?.permissions.shareMeals === true;
    const loading = screen.loading() || screen.detailsLoading();
    const meals = shared && !loading ? screen.dashboard()?.meals : undefined;
    if (meals === undefined) {
        return {
            available: false,
            permissionGranted: shared,
            total: null,
            loadedCount: 0,
            loadedPage: null,
            hasNext: false,
            loading,
            loadingMore: screen.loadingMoreMeals(),
            loadMoreError: screen.moreMealsError(),
            items: [],
        };
    }
    return {
        available: true,
        permissionGranted: shared,
        total: meals.total,
        loadedCount: meals.items.length,
        loadedPage: screen.loadedMealPage(),
        hasNext: meals.items.length < meals.total,
        loading,
        loadingMore: screen.loadingMoreMeals(),
        loadMoreError: screen.moreMealsError(),
        items: meals.items.map(meal => ({ id: meal.id, dateUtc: meal.date })),
    };
}
