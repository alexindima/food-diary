import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { filter, switchMap, take, takeUntil, timer } from 'rxjs';

import { resolveTranslateLanguage } from '../../../../shared/i18n/translate-language.utils';
import { BrowserPerformanceService } from '../../../../shared/platform/browser-performance.service';
import { NutritionDataInvalidationService } from '../../../../shared/state/nutrition-data-invalidation.service';
import { MealService } from '../../api/meal.service';
import type { MealRepeatDayReceipt } from './meal-repeat-day.types';

const DISPLAY_MS = 12_000;
const TRANSIT_MS = 1_000;
const PREFIX = 'MEAL_LIST.REPEAT_DAY.';

// The toast can outlive the dialog and the page. Never store a receipt in navigation or local storage.
@Service()
export class MealRepeatDayUndoService {
    private readonly toast = inject(FdUiToastService);
    private readonly translate = inject(TranslateService);
    private readonly meals = inject(MealService);
    private readonly invalidation = inject(NutritionDataInvalidationService);
    private readonly clock = inject(BrowserPerformanceService);

    public offer(receipt: MealRepeatDayReceipt, single = false): void {
        this.invalidation.reportMealMutation();
        const form = new Intl.PluralRules(resolveTranslateLanguage(this.translate)).select(receipt.count).toUpperCase();
        const message = this.translate.instant(single ? 'MEAL_REPEAT.SAVED' : `${PREFIX}SAVED_${form}`, { count: receipt.count });
        const deadline = receipt.undoDeadlineMs - TRANSIT_MS;
        const available = deadline - this.clock.now();
        if (!(available > 0)) {
            this.toast.success(message);
            return;
        }
        const ref = this.toast.success(message, {
            key: crypto.randomUUID(),
            action: this.translate.instant(`${PREFIX}UNDO`),
            duration: Math.min(DISPLAY_MS, available),
        });
        // Hover and background tabs pause normal toast timers, but the server expiry still applies.
        timer(available)
            .pipe(takeUntil(ref.afterDismissed()))
            .subscribe(() => {
                ref.dismiss();
            });
        ref.onAction()
            .pipe(
                take(1),
                // A suspended tab can receive a click before the overdue timer runs.
                filter(() => this.clock.now() < deadline),
                switchMap(() => this.meals.undoRepeatedDay(receipt.undoToken)),
            )
            .subscribe({
                next: () => {
                    this.invalidation.reportMealMutation();
                    this.toast.success(this.translate.instant(single ? 'MEAL_REPEAT.UNDONE' : `${PREFIX}UNDONE`));
                },
                error: (error: unknown) => {
                    this.invalidation.reportMealMutation();
                    const changed = error instanceof HttpErrorResponse && [HttpStatusCode.Conflict].includes(error.status);
                    this.toast.error(this.translate.instant(PREFIX + (changed ? 'UNDO_CHANGED' : 'UNDO_FAILED')));
                },
            });
    }
}
