import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FD_UI_DIALOG_DATA, FdUiButtonComponent, FdUiDialogHeaderDirective, FdUiDialogRef, FdUiDialogShellComponent } from 'fd-ui-kit';
import { EMPTY, expand, filter, map, type Observable, take } from 'rxjs';

import { SkeletonComponent } from '../../../../../components/shared/skeleton/skeleton';
import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { UserDateTimePipe } from '../../../../../shared/i18n/user-date-time.pipe';
import type { MealId, UserId } from '../../../../../shared/models/semantics/entity-id';
import { createClientValueFormatting } from '../../../lib/client-value-formatting';
import { DietologistFacade } from '../../../lib/dietologist.facade';
import type { DietologistDashboardSnapshot } from '../../../lib/dietologist-dashboard.data';
import { buildMealViews } from '../client-dashboard-lib/client-dashboard.mapper';

export type ClientTaskMealData = { clientId: UserId; mealId: MealId; day: Date };
const PAGE_SIZE = 50;
type MealPage = {
    snapshot: DietologistDashboardSnapshot;
    page: number;
    match: DietologistDashboardSnapshot['meals']['items'][number] | undefined;
};

@Component({
    selector: 'fd-client-task-meal-dialog',
    imports: [TranslatePipe, UserDateTimePipe, SkeletonComponent, FdUiDialogShellComponent, FdUiDialogHeaderDirective, FdUiButtonComponent],
    templateUrl: './client-task-meal-dialog.html',
    styleUrl: './client-task-meal-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientTaskMealDialogComponent {
    private readonly data = inject<ClientTaskMealData>(FD_UI_DIALOG_DATA);
    private readonly api = inject(DietologistFacade);
    private readonly translate = inject(TranslateService);
    protected readonly ref = inject(FdUiDialogRef<ClientTaskMealDialogComponent, void>);
    protected readonly language = injectCurrentLanguage();
    protected readonly imageFailed = signal(false);
    // Read through the same permission-checked, audited dashboard as the client page.
    protected readonly result = rxResource({
        stream: () => {
            const { day, clientId, mealId } = this.data;
            const read = (page: number): Observable<MealPage> =>
                this.api
                    .getClientDashboard(clientId, { dateFrom: day, dateTo: day, page, pageSize: PAGE_SIZE })
                    .pipe(map(snapshot => ({ snapshot, page, match: snapshot.meals.items.find(item => item.id === mealId) })));
            return read(1).pipe(
                expand(({ snapshot, page, match }) =>
                    match === undefined && snapshot.meals.items.length > 0 && page * PAGE_SIZE < snapshot.meals.total
                        ? read(page + 1)
                        : EMPTY,
                ),
                filter(
                    ({ snapshot, match, page }) =>
                        match !== undefined || snapshot.meals.items.length === 0 || page * PAGE_SIZE >= snapshot.meals.total,
                ),
                take(1),
            );
        },
    });
    protected readonly meal = computed(() => {
        const value = this.result.hasValue() ? this.result.value() : null;
        if (value?.match === undefined) {
            return null;
        }
        const language = this.language();
        const translate = (key: string): string => this.translate.instant(key);
        const view = buildMealViews(value.snapshot, createClientValueFormatting(language, translate), translate, language).find(
            item => item.id === this.data.mealId,
        );
        return view === undefined ? null : { ...view, photo: value.match.imageUrl };
    });
}
