import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { dateCaption } from '../../lib/plan-calendar';
import { RecipePlanFacade } from '../../lib/recipe-plan.facade';
import { changesDay, type RecipePlanDay } from '../../lib/recipe-plan-preview';

const FULL_BAR = 100;

@Component({
    selector: 'fd-recipe-plan-energy',
    imports: [TranslatePipe, LocalizedNumberPipe, FdUiIconComponent],
    templateUrl: './recipe-plan-energy.html',
    styleUrl: './recipe-plan-energy.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipePlanEnergyComponent {
    protected readonly vm = inject(RecipePlanFacade);
    private readonly translate = inject(TranslateService);
    protected readonly language = injectCurrentLanguage();
    public readonly selected = input.required<readonly RecipePlanDay[]>();
    public readonly meal = input.required<string>();
    public readonly days = input.required<string>();
    public readonly servings = input.required<string>();
    protected readonly shortName = computed(() => this.vm.recipe()?.name.trim().split(/\s+/u, 1)[0]);

    protected readonly rows = computed(() => {
        const language = this.language();
        const selected = this.selected();
        const peak = Math.max(1, ...selected.filter(changesDay).map(day => day.total ?? 0));
        return selected.map(day => {
            const total = day.total ?? 0;
            const scale = Math.max(total, day.goal ?? peak);
            const before = day.before ?? 0;
            const caption = dateCaption(day.date, language, { weekday: 'short', day: 'numeric', month: 'short' });
            return {
                ...day,
                label: caption.length > 0 ? caption : this.translate.instant('MEAL_PLANS.DAY', { number: day.number }),
                skipped: !changesDay(day),
                over: day.goal !== null && total > day.goal,
                kept: (FULL_BAR * before) / scale,
                added: (FULL_BAR * Math.max(0, total - before)) / scale,
            };
        });
    });
    protected readonly conflicts = computed(() =>
        this.rows().flatMap(day => {
            if (day.occupied === null) {
                return [];
            }
            return [
                {
                    ...day.occupied,
                    number: day.number,
                    label: day.label,
                    replace: day.replace,
                    group: `recipe-conflict-${day.number}`,
                    replaceKey: day.occupied.sameRecipe ? 'MEAL_PLANS.RECIPE.CHANGE_SERVINGS' : 'MEAL_PLANS.RECIPE.REPLACE',
                },
            ];
        }),
    );
}
