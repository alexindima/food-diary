import { afterRenderEffect, ChangeDetectionStrategy, Component, computed, inject, input, output, viewChild } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import type { FdUiCardSurface } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import { AuthService } from '../../../services/auth.service';
import { AiInputBarComponent } from './ai-input-bar';
import type { AiInputBarMode, AiInputBarResult, AiMealClock } from './ai-input-bar.types';

@Component({
    selector: 'fd-ai-input-action-bar',
    imports: [TranslatePipe, FdUiButtonComponent, AiInputBarComponent],
    templateUrl: './ai-input-action-bar.html',
    styleUrl: './ai-input-action-bar.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AiInputActionBarComponent {
    protected readonly isPremium = inject(AuthService).isPremium;
    private readonly composer = viewChild.required(AiInputBarComponent);
    private readonly manualButton = viewChild.required(FdUiButtonComponent);

    public readonly active = input(true);
    public readonly isProcessing = input(false);
    public readonly clearToken = input(0);
    public readonly showManualPrefix = input(false);
    public readonly historyLabelKey = input<string | null>('MEALS_PREVIEW.HISTORY_ACTION');
    public readonly mode = input<AiInputBarMode>('emit');
    public readonly surface = input<FdUiCardSurface>('default');
    public readonly captureMealClock = input<() => AiMealClock>();
    public readonly mealType = input<string | null>(null);
    public readonly inlineMeal = input<string | null>(null);
    public readonly manualPrefixLabelKey = input('MEAL_LIST.MANUAL_ADD_OR');
    public readonly manualActionLabelKey = input('AI_INPUT_BAR.MANUAL_ACTION');
    public readonly manualActionIcon = input('add');

    public readonly mealRecognized = output<AiInputBarResult>();
    public readonly mealCreateRequested = output<AiInputBarResult>();
    public readonly manualAction = output();

    // eslint-disable-next-line local/prefer-protected-template-members -- Editors read this synchronously before navigating or saving.
    public readonly hasDraft = computed(() => this.composer().hasDraft());

    // eslint-disable-next-line local/prefer-protected-template-members -- The parent forwards focus when a meal reminder opens the dashboard.
    public focus(): void {
        const target = this.isPremium() ? this.composer() : this.manualButton();
        target.focus();
    }

    // eslint-disable-next-line local/prefer-protected-template-members -- Quick add calls this through the same view query as focus().
    public saveDraft(): void {
        this.composer().saveDraft();
    }

    public constructor() {
        afterRenderEffect(() => {
            if (this.inlineMeal() !== null && this.active()) {
                this.focus();
            }
        });
    }
}
