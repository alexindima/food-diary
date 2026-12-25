import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiIconComponent } from 'fd-ui-kit';
import { FdUiFormErrorComponent } from 'fd-ui-kit/form-error/fd-ui-form-error';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import type { GoalsMacroDraft } from './goals-editor.models';
import { GoalsNumberInputDirective } from './goals-number-input.directive';

type EditableMacro = GoalsMacroDraft & {
    display: number;
    energy: number | null;
    percentMode: boolean;
    incomplete: boolean;
    invalid: boolean;
    disabled: boolean;
    locked: boolean;
};

const GRAM_STEP = 5;
const STEP_PRECISION = 6;
const LONG_VALUE_THRESHOLD = 1000;

@Component({
    selector: 'fd-goals-macro-control',
    imports: [
        TranslatePipe,
        FdUiButtonComponent,
        FdUiIconComponent,
        FdUiFormErrorComponent,
        LocalizedNumberPipe,
        GoalsNumberInputDirective,
    ],
    templateUrl: './goals-macro-control.html',
    styleUrl: './goals-macro-control.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GoalsMacroControlComponent {
    public readonly macro = input.required<EditableMacro>();
    public readonly valueChange = output<number | null>();
    protected readonly language = injectCurrentLanguage();
    protected readonly inputId = computed(() => `goals-editor-${this.macro().key}`);
    protected readonly step = computed(() => (this.macro().percentMode || this.macro().key === 'fiber' ? 1 : GRAM_STEP));
    protected readonly longValue = computed(() => this.macro().display >= LONG_VALUE_THRESHOLD || !Number.isInteger(this.macro().display));
    protected readonly canReduce = computed(() => !this.macro().disabled && (this.macro().display > 0 || this.macro().invalid));
    protected change(direction: 1 | -1): void {
        const value = this.macro().display + direction * this.step();
        this.valueChange.emit(Math.max(0, Number(value.toFixed(STEP_PRECISION))));
    }
}
