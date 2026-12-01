import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import type { GoalsMacroDraft } from './goals-editor.models';

@Component({
    selector: 'fd-goals-summary-card',
    imports: [TranslatePipe, LocalizedNumberPipe, FdUiIconComponent],
    templateUrl: './goals-summary-card.html',
    styleUrl: './goals-editor.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GoalsSummaryCardComponent {
    public readonly calories = input.required<number>();
    public readonly macros = input.required<GoalsMacroDraft[]>();
    protected readonly calorieMacros = computed(() => this.macros().filter(macro => macro.key !== 'fiber'));
    protected readonly language = injectCurrentLanguage();
}
