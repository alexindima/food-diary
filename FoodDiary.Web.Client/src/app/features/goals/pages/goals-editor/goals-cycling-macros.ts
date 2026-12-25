import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiHintDirective, FdUiIconComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import type { GoalsMacroDraft } from './goals-editor.models';

type DayMacro = Pick<GoalsMacroDraft, 'key' | 'icon' | 'accent' | 'labelKey'> & { value: number | null };

@Component({
    selector: 'fd-goals-cycling-macros',
    imports: [TranslatePipe, LocalizedNumberPipe, FdUiHintDirective, FdUiIconComponent],
    templateUrl: './goals-cycling-macros.html',
    styleUrl: './goals-cycling-macros.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GoalsCyclingMacrosComponent {
    public readonly macros = input.required<readonly DayMacro[]>();
    protected readonly language = injectCurrentLanguage();
}
