import { DecimalPipe } from '@angular/common';
import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    inject,
    Injector,
    input,
    linkedSignal,
    output,
    viewChild,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardHeaderDirective, FdUiCardTitleDirective, FdUiIconComponent } from 'fd-ui-kit';

import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import type { TdeeInsight } from '../../../../shared/models/tdee-insight.data';
import { getEffectiveTdee, getMeaningfulTdeeSuggestion } from '../../lib/tdee-insight-view.mapper';
import { tdeePeriod } from '../../lib/tdee-tracking';
import { TdeeBalanceComponent } from './tdee-balance';
import { TdeeEmblemComponent } from './tdee-emblem';
import { TdeeInsightCardContentComponent } from './tdee-insight-card-content/tdee-insight-card-content';
import { TdeeSetupComponent } from './tdee-setup';
import { TdeeTrackingComponent } from './tdee-tracking';

type Panel = 'overview' | 'details' | 'goal';

@Component({
    selector: 'fd-tdee-insight-card',
    imports: [
        FdUiCardHeaderDirective,
        FdUiCardTitleDirective,
        DecimalPipe,
        SkeletonComponent,
        FdUiButtonComponent,
        FdUiIconComponent,
        TranslatePipe,
        TdeeBalanceComponent,
        TdeeEmblemComponent,
        TdeeInsightCardContentComponent,
        TdeeSetupComponent,
        TdeeTrackingComponent,
    ],
    templateUrl: './tdee-insight-card.html',
    styleUrl: './tdee-insight-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '(keydown.escape)': 'dismiss($event)' },
})
export class TdeeInsightCardComponent {
    private readonly injector = inject(Injector);
    private readonly toggle = viewChild<FdUiButtonComponent>('toggle');
    private readonly balance = viewChild(TdeeBalanceComponent);
    protected readonly locale = injectCurrentLanguage();

    // Undefined means the selected day is pending. A resolved null offers profile setup.
    public readonly insight = input<TdeeInsight | null>();
    public readonly expectSetup = input(false);
    public readonly dailyGoal = input<number | null>(null);
    public readonly isHistorical = input(false);
    public readonly isLoading = input.required<boolean>();
    public readonly isApplyingGoal = input(false);
    public readonly applyGoal = output<number>();
    public readonly goalsAction = output();
    public readonly profileAction = output();
    public readonly mealAction = output();
    public readonly weightAction = output();

    protected readonly effectiveTdee = computed(() => getEffectiveTdee(this.insight()));
    protected readonly target = computed(() => this.dailyGoal() ?? this.insight()?.currentCalorieTarget ?? 0);
    protected readonly adaptive = computed(() => (this.insight()?.adaptiveTdee ?? 0) > 0);
    protected readonly period = computed(() => tdeePeriod(this.insight()?.tracking, this.locale()));
    protected readonly panel = linkedSignal({
        source: computed(() =>
            [this.insight()?.tracking?.endDate, this.insight()?.currentCalorieTarget, this.insight() === undefined].join('/'),
        ),
        computation: (): Panel => 'overview',
    });
    protected readonly titleKey = computed(() => {
        switch (this.panel()) {
            case 'goal': {
                return 'TDEE_CARD.GOAL_TITLE';
            }
            case 'details': {
                return this.adaptive() ? 'TDEE_CARD.DIARY_TITLE' : 'TDEE_CARD.FORMULA_TITLE';
            }
            case 'overview': {
                return 'TDEE_CARD.TITLE';
            }
        }
    });
    protected readonly sourceKey = computed(() => (this.adaptive() ? 'TDEE_CARD.ADAPTIVE_DESCRIPTION' : 'TDEE_CARD.FORMULA_DESCRIPTION'));
    protected readonly sourceIcon = computed(() =>
        this.panel() === 'details' ? 'calendar_month' : this.adaptive() ? 'auto_awesome' : 'person_outline',
    );
    protected readonly headerIcon = computed(() =>
        this.panel() === 'overview'
            ? 'local_fire_department'
            : this.panel() === 'goal'
              ? 'flag'
              : this.adaptive()
                ? 'auto_awesome'
                : 'person_outline',
    );

    protected openGoal(): void {
        this.panel.set('goal');
        afterNextRender(() => this.toggle()?.focus(), { injector: this.injector });
    }

    protected togglePanel(): void {
        if (this.panel() === 'overview') {
            this.panel.set('details');
        } else {
            this.dismiss();
        }
    }

    protected dismiss(event?: Event): void {
        const current = this.panel();
        if (current === 'overview') {
            return;
        }
        event?.stopPropagation();
        this.panel.set('overview');
        afterNextRender(
            () => {
                if (current === 'goal') {
                    this.balance()?.focusGoal();
                } else {
                    this.toggle()?.focus();
                }
            },
            { injector: this.injector },
        );
    }

    protected onApplyGoal(event?: Event): void {
        event?.stopPropagation();
        const target = getMeaningfulTdeeSuggestion(this.insight() ?? null);
        if (target === null || this.isLoading() || this.isApplyingGoal()) {
            return;
        }
        this.applyGoal.emit(target);
    }
}
