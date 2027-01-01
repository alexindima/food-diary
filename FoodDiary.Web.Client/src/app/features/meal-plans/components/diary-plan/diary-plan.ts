import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    inject,
    Injector,
    input,
    linkedSignal,
    output,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardComponent, FdUiCardContentDirective, fdUiCardLoading, FdUiCardSkeletonDirective } from 'fd-ui-kit';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { finalize } from 'rxjs';

import { PageSkeletonComponent } from '../../../../components/shared/page-skeleton/page-skeleton';
import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { PlanEntryDialogComponent, type PlanEntryDialogData } from '../../dialogs/plan-entry-dialog';
import type { PlanEntryDialogResult } from '../../dialogs/plan-entry-frame';
import { PlanProductEntryDialogComponent, type PlanProductEntryDialogData } from '../../dialogs/plan-product-entry-dialog';
import { DiaryPlanFacade, type DiaryPlanItem } from '../../lib/diary-plan.facade';
import { MealPlanDiaryFacade } from '../../lib/meal-plan-diary.facade';
import { DiaryPlanItemComponent } from './diary-plan-item';

@Component({
    selector: 'fd-diary-plan',
    imports: [
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiCardComponent,
        PageSkeletonComponent,
        SkeletonComponent,
        DiaryPlanItemComponent,
    ],
    templateUrl: './diary-plan.html',
    styleUrl: './diary-plan.scss',
    providers: [DiaryPlanFacade, MealPlanDiaryFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DiaryPlanComponent {
    private readonly dialogs = inject(FdUiDialogService);
    private readonly injector = inject(Injector);
    private readonly destroy = inject(DestroyRef);
    protected readonly plan = inject(DiaryPlanFacade);
    protected readonly cardLoading = computed(() => fdUiCardLoading(this.plan.loading(), !this.plan.initialLoading()));
    protected readonly visible = computed(
        () => this.plan.initialLoading() || this.plan.error() || this.plan.pending().length > 0 || this.plan.skippedCount() > 0,
    );
    protected readonly expanded = linkedSignal({ source: this.plan.scope, computation: () => false });

    public readonly date = input.required<string>();
    public readonly remainingCalories = input<number | null>(null);
    public readonly recorded = output();
    private dismiss: (() => void) | null = null;

    public constructor() {
        this.plan.bind(this.date);
        effect(onCleanup => {
            this.plan.scope();
            onCleanup(() => this.dismiss?.());
        });
    }

    protected preview(item: DiaryPlanItem): void {
        if (this.dismiss !== null || this.plan.loading() || !this.plan.pending().includes(item)) {
            return;
        }
        const source = item.source;
        const data = { date: this.date(), caption: this.plan.caption(), readonly: item.readonly };
        const dialog =
            'recipeId' in source
                ? this.dialogs.open<PlanEntryDialogComponent, PlanEntryDialogData, PlanEntryDialogResult>(PlanEntryDialogComponent, {
                      preset: 'confirm',
                      injector: this.injector,
                      data: { ...data, meal: source },
                  })
                : this.dialogs.open<PlanProductEntryDialogComponent, PlanProductEntryDialogData, PlanEntryDialogResult>(
                      PlanProductEntryDialogComponent,
                      {
                          preset: 'confirm',
                          injector: this.injector,
                          data: { ...data, product: source },
                      },
                  );
        this.dismiss = (): void => {
            dialog.close();
        };
        dialog
            .afterClosed()
            .pipe(
                takeUntilDestroyed(this.destroy),
                finalize(() => {
                    this.dismiss = null;
                }),
            )
            .subscribe(result => {
                this.handlePreviewResult(result);
            });
    }

    private handlePreviewResult(result: PlanEntryDialogResult | undefined): void {
        if (result === 'reloadPlan') {
            this.plan.retry();
        } else if (result === 'reloadDiary') {
            this.plan.recorded();
            this.recorded.emit();
        }
    }
}
