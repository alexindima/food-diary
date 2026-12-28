import { ChangeDetectionStrategy, Component, input, output, viewChild } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { AiInputActionBarComponent } from '../../../../../components/shared/ai-input-bar/ai-input-action-bar';
import type { AiInputBarResult } from '../../../../../components/shared/ai-input-bar/ai-input-bar.types';

@Component({
    selector: 'fd-dashboard-quick-add',
    imports: [TranslatePipe, AiInputActionBarComponent],
    templateUrl: './dashboard-quick-add.html',
    styleUrl: '../../dashboard.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardQuickAddComponent {
    public readonly isAiMealSaving = input(false);
    public readonly aiMealClearToken = input(0);
    public readonly mealCreateRequested = output<AiInputBarResult>();
    public readonly manualAdd = output();
    private readonly actionBar = viewChild.required(AiInputActionBarComponent);

    // eslint-disable-next-line local/prefer-protected-template-members -- The parent forwards focus when a meal reminder opens the dashboard.
    public focus(): void {
        this.actionBar().focus();
    }

    // eslint-disable-next-line local/prefer-protected-template-members -- Dashboard calls this through its quick-add view query before navigation.
    public saveDraft(): void {
        this.actionBar().saveDraft();
    }
}
